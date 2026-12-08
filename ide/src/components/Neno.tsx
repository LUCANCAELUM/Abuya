import React, { useMemo, useState } from "react";
import {
  Eye,
  ChevronDown,
  ChevronRight,
  Search,
} from "lucide-react";
import type { SourceSpan } from "../types";

export interface NenoProps {
  ast: { items?: unknown[] } | unknown | null;
  onHighlightSpan: (span: { line: number; col: number; length?: number }) => void;
  focusedFunction?: string | null;
  className?: string;
}

interface AstNodeCard {
  id: string;
  kind: string;
  dholuoConcept: string;
  dholuoTerm: string;
  name?: string;
  op?: string;
  value?: string | number | boolean;
  typeAnnotation?: string;
  effects?: string[];
  isCoroutine?: boolean;
  span?: SourceSpan | null;
  children: AstNodeCard[];
  depth: number;
  raw: unknown;
}

function extractSpan(node: unknown): SourceSpan | null {
  if (node && typeof node === "object") {
    if ("span" in node) {
      const sp = (node as { span?: SourceSpan }).span;
      if (sp && typeof sp.line === "number" && typeof sp.col === "number") return sp;
    }
    if ("line" in node && "col" in node) {
      const n = node as { line?: unknown; col?: unknown };
      if (typeof n.line === "number" && typeof n.col === "number") {
        return {
          byteStart: 0,
          byteEnd: 0,
          scalarStart: 0,
          scalarEnd: 1,
          graphemeStart: 0,
          graphemeEnd: 0,
          line: n.line,
          col: n.col,
        };
      }
    }
  }
  return null;
}

function mapKindToDholuo(kind: string): { term: string; concept: string; color: string } {
  switch (kind) {
    case "FuncDecl":
      return { term: "tich", concept: "Function Declaration", color: "var(--accent-primary)" };
    case "Binding":
    case "LetDecl":
      return { term: "ket", concept: "Variable Binding", color: "var(--status-warn)" };
    case "ConstDecl":
      return { term: "chik", concept: "Constant Declaration", color: "var(--status-info, #38bdf8)" };
    case "Return":
    case "ReturnStmt":
      return { term: "dok", concept: "Return Statement", color: "#f43f5e" };
    case "If":
    case "IfStmt":
      return { term: "ka", concept: "Conditional Branch", color: "#a855f7" };
    case "While":
    case "WhileStmt":
      return { term: "kinde", concept: "While Loop", color: "#ec4899" };
    case "Yield":
    case "YieldStmt":
      return { term: "chiw", concept: "Coroutine Yield", color: "#10b981" };
    case "Match":
    case "MatchStmt":
      return { term: "pimo", concept: "Pattern Match", color: "#6366f1" };
    case "Case":
      return { term: "kaka_ni", concept: "Match Case", color: "#8b5cf6" };
    case "Call":
    case "CallExpr":
      return { term: "luong", concept: "Function Call", color: "#06b6d4" };
    case "Binary":
    case "BinaryExpr":
      return { term: "riwo", concept: "Binary Operation", color: "#14b8a6" };
    case "Ident":
      return { term: "nying'", concept: "Identifier", color: "var(--text-primary)" };
    case "Int":
    case "Float":
      return { term: "namba", concept: "Numeric Literal", color: "#f59e0b" };
    case "Str":
      return { term: "wach", concept: "String Literal", color: "#10b981" };
    case "Bool":
      return { term: "adier_miriambo", concept: "Boolean Literal", color: "#8b5cf6" };
    case "AdtDecl":
      return { term: "kido", concept: "Data Type ADT", color: "#3b82f6" };
    default:
      return { term: "gik", concept: "AST Node", color: "var(--text-secondary)" };
  }
}

function parseAstToCards(node: unknown, depth = 0, prefix = "root"): AstNodeCard[] {
  if (!node || typeof node !== "object") return [];

  if ("items" in node && Array.isArray((node as { items: unknown[] }).items)) {
    return (node as { items: unknown[] }).items.flatMap((item, idx) =>
      parseAstToCards(item, depth, `${prefix}-item${idx}`),
    );
  }

  if (Array.isArray(node)) {
    return node.flatMap((item, idx) => parseAstToCards(item, depth, `${prefix}-${idx}`));
  }

  const obj = node as Record<string, unknown>;
  const kind = typeof obj.kind === "string" ? obj.kind : "AstNode";
  const { term, concept } = mapKindToDholuo(kind);
  const span = extractSpan(obj);
  const name = typeof obj.name === "string" ? obj.name : undefined;
  const op = typeof obj.op === "string" ? obj.op : undefined;
  const isCoroutine = Boolean(obj.isCoroutine);

  let value: string | number | boolean | undefined;
  if (typeof obj.value === "string" || typeof obj.value === "number" || typeof obj.value === "boolean") {
    value = obj.value;
  }

  let typeAnnotation: string | undefined;
  if (obj.ty && typeof obj.ty === "object" && "name" in obj.ty) {
    typeAnnotation = String((obj.ty as { name?: string }).name);
  } else if (obj.returnType && typeof obj.returnType === "object" && "name" in obj.returnType) {
    typeAnnotation = `-> ${String((obj.returnType as { name?: string }).name)}`;
  }

  const effects = Array.isArray(obj.effects) ? (obj.effects as string[]) : undefined;

  const children: AstNodeCard[] = [];
  if (Array.isArray(obj.body)) {
    children.push(...parseAstToCards(obj.body, depth + 1, `${prefix}-body`));
  }
  if (obj.value && typeof obj.value === "object" && !("line" in obj.value && Object.keys(obj.value).length === 2)) {
    children.push(...parseAstToCards(obj.value, depth + 1, `${prefix}-val`));
  }
  if (obj.left) children.push(...parseAstToCards(obj.left, depth + 1, `${prefix}-left`));
  if (obj.right) children.push(...parseAstToCards(obj.right, depth + 1, `${prefix}-right`));
  if (obj.condition) children.push(...parseAstToCards(obj.condition, depth + 1, `${prefix}-cond`));
  if (obj.thenBranch) children.push(...parseAstToCards(obj.thenBranch, depth + 1, `${prefix}-then`));
  if (obj.elseBranch) children.push(...parseAstToCards(obj.elseBranch, depth + 1, `${prefix}-else`));
  if (Array.isArray(obj.args)) children.push(...parseAstToCards(obj.args, depth + 1, `${prefix}-args`));
  if (Array.isArray(obj.params)) {
    for (const p of obj.params as unknown[]) {
      if (p && typeof p === "object") {
        const pObj = p as Record<string, unknown>;
        const pSpan = extractSpan(pObj);
        const pTy = pObj.ty && typeof pObj.ty === "object" && "name" in pObj.ty ? String((pObj.ty as { name?: string }).name) : undefined;
        children.push({
          id: `${prefix}-param-${String(pObj.name ?? "p")}`,
          kind: "Param",
          dholuoTerm: "chiw_nying'",
          dholuoConcept: "Function Parameter",
          name: typeof pObj.name === "string" ? pObj.name : undefined,
          typeAnnotation: pTy,
          span: pSpan,
          children: [],
          depth: depth + 1,
          raw: p,
        });
      }
    }
  }

  return [
    {
      id: prefix,
      kind,
      dholuoTerm: term,
      dholuoConcept: concept,
      name,
      op,
      value,
      typeAnnotation,
      effects,
      isCoroutine,
      span,
      children,
      depth,
      raw: node,
    },
  ];
}

export const Neno: React.FC<NenoProps> = ({
  ast,
  onHighlightSpan,
  focusedFunction,
  className = "",
}) => {
  const [filterKind, setFilterKind] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("" );
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({});

  const cards = useMemo(() => {
    return parseAstToCards(ast);
  }, [ast]);

  const toggleCollapse = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCardHover = (card: AstNodeCard) => {
    setHoveredNodeId(card.id);
    if (card.span) {
      const length =
        card.span.scalarEnd && card.span.scalarStart
          ? Math.max(1, card.span.scalarEnd - card.span.scalarStart)
          : card.name?.length || 2;
      onHighlightSpan({
        line: card.span.line,
        col: card.span.col,
        length,
      });
    }
  };

  const handleCardLeave = () => {
    setHoveredNodeId(null);
  };

  const handleCardClick = (card: AstNodeCard) => {
    setSelectedNodeId((prev) => (prev === card.id ? null : card.id));
    if (card.span) {
      const length =
        card.span.scalarEnd && card.span.scalarStart
          ? Math.max(1, card.span.scalarEnd - card.span.scalarStart)
          : card.name?.length || 2;
      onHighlightSpan({
        line: card.span.line,
        col: card.span.col,
        length,
      });
    }
  };

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cards.filter((card) => {
      if (filterKind !== "all") {
        if (filterKind === "functions" && card.kind !== "FuncDecl") return false;
        if (filterKind === "bindings" && card.kind !== "Binding" && card.kind !== "LetDecl" && card.kind !== "ConstDecl") return false;
        if (filterKind === "conditionals" && card.kind !== "If" && card.kind !== "IfStmt") return false;
        if (filterKind === "returns" && card.kind !== "Return" && card.kind !== "ReturnStmt") return false;
      }
      if (q) {
        const matchesName = card.name?.toLowerCase().includes(q);
        const matchesKind = card.kind.toLowerCase().includes(q);
        const matchesTerm = card.dholuoTerm.toLowerCase().includes(q);
        const matchesConcept = card.dholuoConcept.toLowerCase().includes(q);
        const matchesOp = card.op?.toLowerCase().includes(q);
        const matchesValue = String(card.value ?? "").toLowerCase().includes(q);
        return matchesName || matchesKind || matchesTerm || matchesConcept || matchesOp || matchesValue;
      }
      return true;
    });
  }, [cards, filterKind, searchQuery]);

  const totalStats = useMemo(() => {
    let count = 0;
    let functions = 0;
    let bindings = 0;
    const walk = (items: AstNodeCard[]) => {
      for (const item of items) {
        count++;
        if (item.kind === "FuncDecl") functions++;
        if (item.kind === "Binding" || item.kind === "LetDecl") bindings++;
        walk(item.children);
      }
    };
    walk(cards);
    return { count, functions, bindings };
  }, [cards]);

  const renderCard = (card: AstNodeCard) => {
    const isHovered = hoveredNodeId === card.id;
    const isSelected = selectedNodeId === card.id;
    const isFocused = Boolean(
      focusedFunction && card.kind === "FuncDecl" && card.name === focusedFunction,
    );
    const isCollapsed = Boolean(collapsedCards[card.id]);
    const { color } = mapKindToDholuo(card.kind);

    return (
      <div
        key={card.id}
        onMouseEnter={() => handleCardHover(card)}
        onMouseLeave={handleCardLeave}
        onClick={() => handleCardClick(card)}
        className="group relative rounded-lg border transition-all duration-150 cursor-pointer overflow-hidden mb-2 text-left shadow-sm"
        style={{
          backgroundColor: isSelected
            ? "var(--accent-subtle)"
            : isHovered
              ? "var(--bg-surface-2)"
              : "var(--bg-surface-1, var(--bg-surface-2))",
          borderColor: isHovered || isSelected
            ? "var(--accent-primary)"
            : isFocused
              ? "var(--accent-primary)"
              : "var(--border-hairline)",
          boxShadow: isHovered ? "0 4px 14px rgba(0, 0, 0, 0.15)" : undefined,
        }}
      >
        <div className="flex items-center justify-between px-2.5 py-1.5 border-b gap-2 text-xs" style={{ borderColor: "var(--border-hairline)" }}>
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-mono-code font-bold uppercase tracking-wider shrink-0"
              style={{
                backgroundColor: "var(--bg-surface-3)",
                color,
                border: `1px solid ${color}33`,
              }}
            >
              {card.dholuoTerm}
            </span>

            <span className="font-mono-code font-medium text-[11px] text-[var(--text-primary)] truncate">
              {card.kind}
            </span>

            {card.name && (
              <span className="font-mono-code font-bold text-[12px] text-[var(--accent-primary)] truncate">
                {card.name}
              </span>
            )}
            {card.op && (
              <span className="font-mono-code font-bold text-[11px] text-[var(--status-warn)] px-1 rounded bg-[var(--bg-surface-3)]">
                {card.op}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {card.span && (
              <span
                className="font-mono-code text-[10px] px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: isHovered ? "var(--accent-subtle)" : "var(--bg-surface-3)",
                  color: isHovered ? "var(--accent-primary)" : "var(--text-muted)",
                }}
              >
                L{card.span.line}:C{card.span.col}
              </span>
            )}

            {card.children.length > 0 && (
              <button
                type="button"
                onClick={(e) => toggleCollapse(card.id, e)}
                className="p-0.5 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                title={isCollapsed ? "Expand Children" : "Collapse Children"}
              >
                {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>

        <div className="px-2.5 py-2 text-[11px] space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[var(--text-secondary)]">
            <span className="text-[var(--text-muted)] text-[10.5px] italic">
              {card.dholuoConcept}
            </span>

            {card.typeAnnotation && (
              <span className="px-1.5 py-0.2 rounded font-mono-code text-[10px] bg-[var(--bg-surface-3)] text-[var(--status-info, #38bdf8)] border border-[var(--border-hairline)]">
                {card.typeAnnotation}
              </span>
            )}

            {card.value !== undefined && (
              <span className="px-1.5 py-0.2 rounded font-mono-code text-[10px] bg-[var(--bg-surface-3)] text-[var(--status-warn)]">
                = {JSON.stringify(card.value)}
              </span>
            )}

            {card.isCoroutine && (
              <span className="px-1.5 py-0.2 rounded text-[10px] bg-emerald-950/40 text-emerald-400 border border-emerald-800/40">
                miyo (coroutine)
              </span>
            )}

            {card.effects && card.effects.length > 0 && (
              <span className="px-1.5 py-0.2 rounded font-mono-code text-[10px] bg-purple-950/40 text-purple-300 border border-purple-800/40">
                !&#123;{card.effects.join(", ")}&#125;
              </span>
            )}
          </div>

          {isHovered && card.span && (
            <div className="text-[10px] text-[var(--accent-primary)] font-mono-code flex items-center gap-1 pt-0.5 animate-pulse">
              <Eye className="w-3 h-3" />
              <span>Hovering node · Highlighting editor lines {card.span.line}:{card.span.col}</span>
            </div>
          )}

          {card.children.length > 0 && !isCollapsed && (
            <div className="pt-2 pl-2 border-l-2 ml-1 space-y-1" style={{ borderColor: "var(--border-hairline)" }}>
              {card.children.map((child) => renderCard(child))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`flex flex-col h-full min-h-0 bg-[var(--bg-surface-1)] text-[var(--text-primary)] ${className}`}>
      <div
        className="px-3 py-2 border-b flex flex-col gap-2 shrink-0 bg-[var(--bg-surface-2)]"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Eye className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-xs font-bold font-mono-code text-[var(--text-primary)]">
              Neno (AST Interactive Cards)
            </h3>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-subtle)] text-[var(--accent-primary)] font-mono-code">
              {totalStats.count} nodes
            </span>
          </div>

          <div className="flex items-center gap-2 text-[10.5px] text-[var(--text-muted)] font-mono-code">
            <span>{totalStats.functions} tich</span>
            <span>·</span>
            <span>{totalStats.bindings} ket</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3 h-3 text-[var(--text-muted)] absolute left-2 top-2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Many kadi mar AST (Filter nodes, names, ops)..."
              className="w-full pl-7 pr-2 py-1 text-[11px] rounded bg-[var(--bg-surface-3)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] font-mono-code"
            />
          </div>

          <div className="flex items-center gap-1 shrink-0 overflow-x-auto">
            {(
              [
                ["all", "Duto"],
                ["functions", "Tich"],
                ["bindings", "Ket/Chik"],
                ["conditionals", "Ka"],
                ["returns", "Dok"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilterKind(id)}
                className="px-2 py-0.5 rounded text-[10px] font-mono-code cursor-pointer transition-colors"
                style={{
                  backgroundColor: filterKind === id ? "var(--accent-primary)" : "var(--bg-surface-3)",
                  color: filterKind === id ? "white" : "var(--text-secondary)",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 min-h-0">
        <div className="text-[10.5px] text-[var(--text-muted)] px-1 pb-2 flex items-center justify-between">
          <span>Keto teke e kadi (hover) mondo oter ndiko e Monaco:</span>
          {hoveredNodeId && (
            <span className="text-[var(--accent-primary)] font-mono-code font-semibold">Active Hover</span>
          )}
        </div>

        {filteredCards.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--text-muted)]">
            Onge kadi moromo e yadh AST. Tem loko paro mar search kata yao fayil moro.
          </div>
        ) : (
          filteredCards.map((card) => renderCard(card))
        )}
      </div>
    </div>
  );
};

export default Neno;
