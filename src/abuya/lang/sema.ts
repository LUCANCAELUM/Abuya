import type { ExprNode, ModuleItem, PatternNode, ProgramAst, StmtNode, TypeExpr } from "./ast.js";
import type { OwnershipMarker, SourceSpan } from "./lexer.js";
import type { EffectKind } from "./spec.js";

export type AbuyaType =
  | { kind: "Prim"; name: string }
  | { kind: "Compound"; name: string; args: AbuyaType[] }
  | { kind: "Adt"; name: string; args: AbuyaType[] }
  | { kind: "Func"; params: Array<{ ownership: OwnershipMarker | null; ty: AbuyaType }>; ret: AbuyaType; effects: EffectKind[] }
  | { kind: "Unknown" };

export type OwnershipState = "Owned" | "Moved" | "SharedBorrowed" | "ExclusiveBorrowed";

export interface BindingRecord {
  name: string;
  ty: AbuyaType;
  ownership: OwnershipState;
  movedLine?: number;
  sharedCount: number;
  scopeDepth: number;
  effects?: EffectKind[];
  span: SourceSpan;
}

export interface SemanticDiagnostic {
  level: "error" | "warning";
  code: string;
  message: string;
  hint?: string;
  span: SourceSpan;
}

export interface SemaResult {
  ok: boolean;
  diagnostics: SemanticDiagnostic[];
  adtVariants: Map<string, string[]>;
  symbols: Map<string, BindingRecord>;
  inferredTypes: Map<ExprNode, AbuyaType>;
}

const COPY_PRIMITIVES = new Set([
  "I8", "I16", "I32", "I64", "I128",
  "U8", "U16", "U32", "U64", "U128",
  "F32", "F64", "Bool", "Char", "Unit", "Never",
]);

export function formatAbuyaType(t: AbuyaType): string {
  switch (t.kind) {
    case "Prim":
      return t.name;
    case "Compound":
    case "Adt":
      return t.args.length > 0 ? `${t.name}<${t.args.map(formatAbuyaType).join(", ")}>` : t.name;
    case "Func":
      return `(${t.params.map((p) => formatAbuyaType(p.ty)).join(", ")}) -> ${formatAbuyaType(t.ret)} !{${t.effects.join(", ")}}`;
    case "Unknown":
      return "Unknown";
  }
}

export function isCopyType(t: AbuyaType): boolean {
  return t.kind === "Prim" && COPY_PRIMITIVES.has(t.name);
}

export function resolveTypeExpr(te: TypeExpr): AbuyaType {
  const args = te.genericArgs.map(resolveTypeExpr);
  if (
    ["I8", "I16", "I32", "I64", "I128", "U8", "U16", "U32", "U64", "U128", "F32", "F64", "Bool", "Char", "String", "Unit", "Never"].includes(
      te.name,
    )
  ) {
    return { kind: "Prim", name: te.name };
  }
  if (["Array", "Slice", "List", "Map", "Set", "Tuple", "Option", "Result", "Stream", "Actor"].includes(te.name)) {
    return { kind: "Compound", name: te.name, args };
  }
  return { kind: "Adt", name: te.name, args };
}

function typesCompatible(expected: AbuyaType, actual: AbuyaType): boolean {
  if (expected.kind === "Unknown" || actual.kind === "Unknown") return true;
  if (expected.kind === "Prim" && actual.kind === "Prim") {
    return expected.name === actual.name;
  }
  if (
    (expected.kind === "Compound" || expected.kind === "Adt") &&
    expected.kind === actual.kind &&
    expected.name === actual.name
  ) {
    if (expected.args.length !== actual.args.length) return true;
    return expected.args.every((a, i) => typesCompatible(a, actual.args[i]));
  }
  return false;
}

const ZERO_SPAN: SourceSpan = {
  byteStart: 0,
  byteEnd: 0,
  scalarStart: 0,
  scalarEnd: 0,
  graphemeStart: 0,
  graphemeEnd: 0,
  line: 1,
  col: 1,
};

export class AbuyaSemanticAnalyzer {
  private scopes: Array<Map<string, BindingRecord>> = [new Map()];
  private adtVariants = new Map<string, string[]>([
    ["Result", ["Yie", "Ketho"]],
    ["Option", ["Some", "None"]],
  ]);
  private diagnostics: SemanticDiagnostic[] = [];
  private activeEffects: EffectKind[][];
  private inferredTypes = new Map<ExprNode, AbuyaType>();

  constructor(
    extraBuiltins?: Record<string, { params: AbuyaType[]; ret: AbuyaType; effects: EffectKind[] }>,
    topLevelEffects: EffectKind[] = ["pure", "mut", "io"],
  ) {
    this.activeEffects = [topLevelEffects.includes("pure") ? topLevelEffects : ["pure", ...topLevelEffects]];
    const builtins = this.scopes[0];
    const seed = (name: string, params: AbuyaType[], ret: AbuyaType, effects: EffectKind[]) => {
      builtins.set(name, {
        name,
        ty: { kind: "Func", params: params.map((ty) => ({ ownership: null, ty })), ret, effects },
        ownership: "Owned",
        sharedCount: 0,
        scopeDepth: 0,
        effects,
        span: ZERO_SPAN,
      });
    };
    seed("print", [{ kind: "Unknown" }], { kind: "Prim", name: "Unit" }, ["io"]);
    seed("len", [{ kind: "Unknown" }], { kind: "Prim", name: "I64" }, ["pure"]);
    seed("abs", [{ kind: "Prim", name: "I64" }], { kind: "Prim", name: "I64" }, ["pure"]);
    seed("sqrt", [{ kind: "Prim", name: "F64" }], { kind: "Prim", name: "F64" }, ["pure"]);
    seed("range", [{ kind: "Prim", name: "I64" }], { kind: "Compound", name: "List", args: [{ kind: "Prim", name: "I64" }] }, ["pure"]);
    seed("Some", [{ kind: "Unknown" }], { kind: "Compound", name: "Option", args: [{ kind: "Unknown" }] }, ["pure"]);
    seed("None", [], { kind: "Compound", name: "Option", args: [{ kind: "Unknown" }] }, ["pure"]);
    if (extraBuiltins) {
      for (const [k, v] of Object.entries(extraBuiltins)) {
        seed(k, v.params, v.ret, v.effects);
      }
    }
  }

  private error(code: string, message: string, span: SourceSpan, hint?: string): void {
    this.diagnostics.push({ level: "error", code, message, hint, span });
  }

  private pushScope(): void {
    this.scopes.push(new Map());
  }

  private popScope(): void {
    if (this.scopes.length > 1) this.scopes.pop();
  }

  private lookup(name: string): BindingRecord | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const hit = this.scopes[i].get(name);
      if (hit) return hit;
    }
    return undefined;
  }

  analyze(program: ProgramAst): SemaResult {
    // Pass 1: register ADTs & function signatures
    for (const item of program.items) {
      if (item.kind === "TypeDecl") {
        this.adtVariants.set(
          item.name,
          item.variants.map((v) => v.name),
        );
      } else if (item.kind === "FuncDecl") {
        const ty: AbuyaType = {
          kind: "Func",
          params: item.params.map((p) => ({ ownership: p.ownership, ty: resolveTypeExpr(p.ty) })),
          ret: item.returnType ? resolveTypeExpr(item.returnType) : { kind: "Prim", name: "Unit" },
          effects: item.effects.length > 0 ? item.effects : ["pure"],
        };
        this.scopes[0].set(item.name, {
          name: item.name,
          ty,
          ownership: "Owned",
          sharedCount: 0,
          scopeDepth: 0,
          effects: item.effects.length > 0 ? item.effects : ["pure"],
          span: item.span,
        });
      }
    }

    // Pass 2: check all module items
    for (const item of program.items) {
      this.checkItem(item);
    }

    const symbols = new Map<string, BindingRecord>();
    for (const scope of this.scopes) {
      for (const [k, v] of scope.entries()) symbols.set(k, v);
    }

    return {
      ok: this.diagnostics.every((d) => d.level !== "error"),
      diagnostics: this.diagnostics,
      adtVariants: this.adtVariants,
      symbols,
      inferredTypes: this.inferredTypes,
    };
  }

  private checkItem(item: ModuleItem): void {
    if (item.kind === "FuncDecl") {
      const effects: EffectKind[] = item.effects.length > 0 ? item.effects : ["pure"];
      this.activeEffects.push(effects);
      this.pushScope();
      const depth = this.scopes.length - 1;
      const top = this.scopes[depth];
      for (const p of item.params) {
        top.set(p.name, {
          name: p.name,
          ty: resolveTypeExpr(p.ty),
          ownership:
            p.ownership === "SharedBorrow"
              ? "SharedBorrowed"
              : p.ownership === "ExclusiveBorrow"
                ? "ExclusiveBorrowed"
                : "Owned",
          sharedCount: p.ownership === "SharedBorrow" ? 1 : 0,
          scopeDepth: depth,
          span: p.span,
        });
      }
      for (const s of item.body) {
        this.checkStmt(s);
      }
      this.popScope();
      this.activeEffects.pop();
    } else if (item.kind === "Stmt") {
      this.checkStmt(item.stmt);
    }
  }

  private checkStmt(stmt: StmtNode): void {
    switch (stmt.kind) {
      case "Binding": {
        const valTy = this.checkExpr(stmt.value);
        const declTy = stmt.ty ? resolveTypeExpr(stmt.ty) : valTy;
        if (stmt.ty && !typesCompatible(declTy, valTy)) {
          this.error(
            "E_TYPE_MISMATCH",
            `expected ${formatAbuyaType(declTy)} for '${stmt.name}', found ${formatAbuyaType(valTy)}`,
            stmt.span,
          );
        }
        const top = this.scopes[this.scopes.length - 1];
        if (top.has(stmt.name)) {
          this.error("E_REDECL", `'${stmt.name}' is already declared in this scope`, stmt.span);
        } else {
          top.set(stmt.name, {
            name: stmt.name,
            ty: declTy,
            ownership: "Owned",
            sharedCount: 0,
            scopeDepth: this.scopes.length - 1,
            span: stmt.span,
          });
        }
        break;
      }
      case "AssignStmt": {
        const curEff = this.activeEffects[this.activeEffects.length - 1];
        if (curEff.includes("pure") && !curEff.includes("mut")) {
          this.error("E_EFFECT_PURE", "state mutation requires !{mut} in a !{pure} context", stmt.span);
        }
        if (stmt.target.kind === "Ident") {
          const info = this.lookup(stmt.target.name);
          if (!info) {
            this.error("E_UNDEF", `undefined binding '${stmt.target.name}'`, stmt.span);
          } else if (info.ownership === "Moved") {
            this.error(
              "E_USE_AFTER_MOVE",
              `cannot assign to moved value '${stmt.target.name}' (moved at line ${info.movedLine})`,
              stmt.span,
            );
          } else if (info.ownership === "SharedBorrowed") {
            this.error(
              "E_MUT_THROUGH_SHARED",
              `cannot mutate '${stmt.target.name}' through a shared borrow (&)`,
              stmt.span,
            );
          }
        }
        this.checkExpr(stmt.value);
        break;
      }
      case "Conditional": {
        const cty = this.checkExpr(stmt.cond);
        if (cty.kind !== "Unknown" && !(cty.kind === "Prim" && cty.name === "Bool")) {
          this.error("E_COND_BOOL", `condition must be Bool, found ${formatAbuyaType(cty)}`, stmt.cond.span);
        }
        this.pushScope();
        for (const s of stmt.thenBlock) this.checkStmt(s);
        this.popScope();
        if (stmt.elseBlock) {
          this.pushScope();
          for (const s of stmt.elseBlock) this.checkStmt(s);
          this.popScope();
        }
        break;
      }
      case "While":
        this.checkExpr(stmt.cond);
        this.pushScope();
        for (const s of stmt.body) this.checkStmt(s);
        this.popScope();
        break;
      case "For": {
        this.checkExpr(stmt.iterable);
        this.pushScope();
        const depth = this.scopes.length - 1;
        this.scopes[depth].set(stmt.variable, {
          name: stmt.variable,
          ty: { kind: "Unknown" },
          ownership: "Owned",
          sharedCount: 0,
          scopeDepth: depth,
          span: stmt.span,
        });
        for (const s of stmt.body) this.checkStmt(s);
        this.popScope();
        break;
      }
      case "Repeat":
        this.checkExpr(stmt.count);
        this.pushScope();
        for (const s of stmt.body) this.checkStmt(s);
        this.popScope();
        break;
      case "Return":
        if (stmt.value) {
          if (
            stmt.value.kind === "Morph" &&
            (stmt.value.marker === "SharedBorrow" || stmt.value.marker === "ExclusiveBorrow") &&
            stmt.value.expr.kind === "Ident"
          ) {
            const info = this.lookup(stmt.value.expr.name);
            if (info && info.scopeDepth > 0) {
              this.error(
                "E_DANGLING_REF",
                `cannot return borrow of local binding '${info.name}' that outlives its owner`,
                stmt.span,
                "Return an owned value with '^' instead of a local borrow.",
              );
            }
          }
          this.checkExpr(stmt.value);
        }
        break;
      case "Yield":
        this.checkExpr(stmt.value);
        break;
      case "ExprStmt":
        this.checkExpr(stmt.expr);
        break;
      case "Block":
        this.pushScope();
        for (const s of stmt.stmts) this.checkStmt(s);
        this.popScope();
        break;
    }
  }

  private checkExpr(expr: ExprNode): AbuyaType {
    const ty = this.inferExpr(expr);
    this.inferredTypes.set(expr, ty);
    return ty;
  }

  private inferExpr(expr: ExprNode): AbuyaType {
    switch (expr.kind) {
      case "Int":
        return { kind: "Prim", name: "I64" };
      case "Float":
        return { kind: "Prim", name: "F64" };
      case "Str":
        return { kind: "Prim", name: "String" };
      case "Bool":
        return { kind: "Prim", name: "Bool" };
      case "Ident": {
        const info = this.lookup(expr.name);
        if (!info) return { kind: "Unknown" };
        if (info.ownership === "Moved") {
          this.error(
            "E_USE_AFTER_MOVE",
            `use of moved value '${expr.name}' (previously moved at line ${info.movedLine})`,
            expr.span,
          );
        }
        return info.ty;
      }
      case "Morph": {
        if (expr.expr.kind === "Ident") {
          const info = this.lookup(expr.expr.name);
          if (info) {
            if (expr.marker === "Owned") {
              if (info.ownership === "Moved") {
                this.error(
                  "E_DOUBLE_MOVE",
                  `cannot move '${info.name}' twice (already moved at line ${info.movedLine})`,
                  expr.span,
                );
              } else if (info.ownership === "SharedBorrowed" || info.ownership === "ExclusiveBorrowed") {
                this.error("E_MOVE_WHILE_BORROWED", `cannot move '${info.name}' while it is borrowed`, expr.span);
              } else if (!isCopyType(info.ty)) {
                info.ownership = "Moved";
                info.movedLine = expr.span.line;
              }
            } else if (expr.marker === "SharedBorrow") {
              if (info.ownership === "Moved") {
                this.error("E_BORROW_MOVED", `cannot borrow moved value '${info.name}'`, expr.span);
              } else if (info.ownership === "ExclusiveBorrowed") {
                this.error(
                  "E_CONFLICT_BORROW",
                  `cannot take shared borrow &${info.name} while exclusive borrow &!${info.name} is active`,
                  expr.span,
                );
              } else {
                info.ownership = "SharedBorrowed";
                info.sharedCount += 1;
              }
            } else if (expr.marker === "ExclusiveBorrow") {
              if (info.ownership === "Moved") {
                this.error("E_BORROW_MOVED", `cannot take exclusive borrow of moved value '${info.name}'`, expr.span);
              } else if (info.ownership === "SharedBorrowed") {
                this.error(
                  "E_CONFLICT_BORROW",
                  `cannot take exclusive borrow &!${info.name} while shared borrow &${info.name} is active`,
                  expr.span,
                );
              } else if (info.ownership === "ExclusiveBorrowed") {
                this.error("E_DOUBLE_EXCL_BORROW", `cannot take multiple concurrent exclusive borrows &!${info.name}`, expr.span);
              } else {
                info.ownership = "ExclusiveBorrowed";
              }
            }
            return info.ty;
          }
        }
        return this.checkExpr(expr.expr);
      }
      case "Array": {
        let elem: AbuyaType = { kind: "Unknown" };
        for (const it of expr.items) elem = this.checkExpr(it);
        return { kind: "Compound", name: "List", args: [elem] };
      }
      case "Unary": {
        const inner = this.checkExpr(expr.expr);
        return expr.op === "not" ? { kind: "Prim", name: "Bool" } : inner;
      }
      case "Binary": {
        const lt = this.checkExpr(expr.left);
        this.checkExpr(expr.right);
        if (["==", "!=", "<", ">", "<=", ">=", "and", "or"].includes(expr.op)) {
          return { kind: "Prim", name: "Bool" };
        }
        return lt;
      }
      case "Assign": {
        this.checkExpr(expr.target);
        this.checkExpr(expr.value);
        return { kind: "Prim", name: "Unit" };
      }
      case "Pipe": {
        this.checkExpr(expr.left);
        return this.checkExpr(expr.right);
      }
      case "Call": {
        for (const a of expr.args) this.checkExpr(a);
        if (expr.callee.kind === "Ident") {
          const info = this.lookup(expr.callee.name);
          if (info && info.ty.kind === "Func") {
            const curEff = this.activeEffects[this.activeEffects.length - 1];
            if (curEff.includes("pure")) {
              for (const eff of info.ty.effects) {
                if (eff !== "pure" && !curEff.includes(eff)) {
                  this.error(
                    "E_EFFECT_CALL",
                    `!{pure} context cannot call '${expr.callee.name}' requiring !{${eff}}`,
                    expr.span,
                  );
                }
              }
            }
            return info.ty.ret;
          }
        }
        return { kind: "Unknown" };
      }
      case "Field":
        this.checkExpr(expr.target);
        return { kind: "Unknown" };
      case "Index":
        this.checkExpr(expr.target);
        this.checkExpr(expr.index);
        return { kind: "Unknown" };
      case "ResultOk":
        return { kind: "Compound", name: "Result", args: [this.checkExpr(expr.value), { kind: "Unknown" }] };
      case "ResultErr":
        return { kind: "Compound", name: "Result", args: [{ kind: "Unknown" }, this.checkExpr(expr.value)] };
      case "Match": {
        const subjTy = this.checkExpr(expr.subject);
        const covered = new Set<string>();
        let hasWildcard = false;
        let resultTy: AbuyaType = { kind: "Unknown" };
        for (const arm of expr.arms) {
          this.pushScope();
          const depth = this.scopes.length - 1;
          this.bindPattern(arm.pattern, depth, covered, arm.guard !== null);
          if (arm.pattern.kind === "Wildcard" && !arm.guard) hasWildcard = true;
          if (arm.pattern.kind === "Ident" && !arm.guard) hasWildcard = true;
          if (arm.guard) this.checkExpr(arm.guard);
          resultTy = this.checkExpr(arm.body);
          this.popScope();
        }
        if (!hasWildcard) {
          let expected: string[] | undefined;
          if (subjTy.kind === "Compound" && subjTy.name === "Result") expected = ["Yie", "Ketho"];
          else if (subjTy.kind === "Compound" && subjTy.name === "Option") expected = ["Some", "None"];
          else if (subjTy.kind === "Adt") expected = this.adtVariants.get(subjTy.name);
          if (expected) {
            const missing = expected.filter((v) => !covered.has(v));
            if (missing.length > 0) {
              this.error(
                "E_NON_EXHAUSTIVE",
                `non-exhaustive 'nyiso' match on ${formatAbuyaType(subjTy)}; missing variants: ${missing.join(", ")}`,
                expr.span,
                `Add arms for ${missing.join(", ")} or '_' wildcard.`,
              );
            }
          }
        }
        return resultTy;
      }
    }
  }

  private bindPattern(
    pat: PatternNode,
    depth: number,
    covered: Set<string>,
    hasGuard: boolean,
  ): void {
    if (pat.kind === "Ident") {
      this.scopes[depth].set(pat.name, {
        name: pat.name,
        ty: { kind: "Unknown" },
        ownership: "Owned",
        sharedCount: 0,
        scopeDepth: depth,
        span: pat.span,
      });
    } else if (pat.kind === "Ctor") {
      if (!hasGuard) covered.add(pat.name);
      for (const arg of pat.args) this.bindPattern(arg, depth, covered, hasGuard);
    }
  }
}
