import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, X, Cpu, Eye } from "lucide-react";
import type { InspectResult, SourceSpan, TokenEntry } from "../types";
import { Neno } from "./Neno";

interface PipelineInspectorProps {
  result: InspectResult | null;
  loading: boolean;
  focusedFunction: string | null;
  onHighlightSpan: (span: { line: number; col: number; length?: number }) => void;
  onClose: () => void;
}

type InspectorTab = "tokens" | "ast" | "neno" | "ir";
type IrView = "ssa" | "mir" | "bytecode" | "wat" | "llvm" | "svg";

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

function getAstNodeLabel(node: unknown): string {
  if (!node || typeof node !== "object") return String(node);
  const obj = node as Record<string, unknown>;
  const kind = typeof obj.kind === "string" ? obj.kind : "Node";
  const name = typeof obj.name === "string" ? ` ${obj.name}` : "";
  const op = typeof obj.op === "string" ? ` (${obj.op})` : "";
  const val =
    typeof obj.value === "string" || typeof obj.value === "number" || typeof obj.value === "boolean"
      ? ` = ${JSON.stringify(obj.value)}`
      : "";
  return `${kind}${name}${op}${val}`;
}

const AstTreeNode: React.FC<{
  label?: string;
  node: unknown;
  depth?: number;
  focusedFunction: string | null;
  onSelectSpan: (span: SourceSpan) => void;
}> = ({ label, node, depth = 0, focusedFunction, onSelectSpan }) => {
  const isObj = node !== null && typeof node === "object";
  const isArr = Array.isArray(node);
  const span = extractSpan(node);
  const nodeKind = isObj && !isArr ? (node as Record<string, unknown>).kind : null;
  const nodeName = isObj && !isArr ? (node as Record<string, unknown>).name : null;
  const isFocused = Boolean(focusedFunction && nodeKind === "FuncDecl" && nodeName === focusedFunction);

  const [open, setOpen] = useState(depth < 2 || isFocused);

  const childEntries = useMemo(() => {
    if (!isObj) return [];
    if (isArr) {
      return (node as unknown[]).map((item, idx) => [`[${idx}]`, item] as const);
    }
    return Object.entries(node as Record<string, unknown>).filter(
      ([k, v]) => k !== "span" && v !== null && v !== undefined && (!Array.isArray(v) || v.length > 0),
    );
  }, [node, isObj, isArr]);

  if (!isObj) {
    return (
      <div
        className="flex items-center gap-1.5 py-0.5 text-[11.5px] font-mono-code"
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
      >
        {label && <span className="text-[var(--text-muted)]">{label}:</span>}
        <span className="text-[var(--text-primary)] break-all">{String(node)}</span>
      </div>
    );
  }

  const displayTitle = isArr
    ? `${label ?? "list"} (${(node as unknown[]).length})`
    : label && label !== "items" && !label.startsWith("[")
      ? `${label}: ${getAstNodeLabel(node)}`
      : getAstNodeLabel(node);

  return (
    <div>
      <div
        onClick={() => {
          if (childEntries.length > 0) setOpen((v) => !v);
          if (span) onSelectSpan(span);
        }}
        className="flex items-center gap-1 py-0.5 pr-2 cursor-pointer rounded hover:bg-[var(--bg-surface-2)] text-[11.5px] font-mono-code"
        style={{
          paddingLeft: `${depth * 12 + 4}px`,
          backgroundColor: isFocused ? "var(--accent-subtle)" : undefined,
        }}
      >
        {childEntries.length > 0 ? (
          open ? (
            <ChevronDown className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
          )
        ) : (
          <span className="w-3 shrink-0" />
        )}
        <span
          className="truncate"
          style={{ color: isFocused ? "var(--accent-primary)" : "var(--text-primary)" }}
        >
          {displayTitle}
        </span>
        {span && (
          <span className="ml-auto text-[10px] text-[var(--text-muted)] shrink-0">
            {span.line}:{span.col}
          </span>
        )}
      </div>
      {open &&
        childEntries.map(([k, v]) => (
          <AstTreeNode
            key={k}
            label={k}
            node={v}
            depth={depth + 1}
            focusedFunction={focusedFunction}
            onSelectSpan={onSelectSpan}
          />
        ))}
    </div>
  );
};

export const PipelineInspector: React.FC<PipelineInspectorProps> = ({
  result,
  loading,
  focusedFunction,
  onHighlightSpan,
  onClose,
}) => {
  const [tab, setTab] = useState<InspectorTab>("ast");
  const [irView, setIrView] = useState<IrView>("mir");

  const irContent = useMemo(() => {
    if (!result) return "";
    switch (irView) {
      case "ssa":
        return result.ssaText || "// SSA output unavailable (fix diagnostics first)";
      case "mir":
        return result.mirText || "// AbuyaMIR output unavailable (fix diagnostics first)";
      case "bytecode":
        return result.disassembly || "// .abyc disassembly unavailable";
      case "wat":
        return result.wasmWat || "// WebAssembly WAT unavailable";
      case "llvm":
        return result.llvmIr || "// LLVM IR unavailable";
      case "svg":
        return result.ssaSvg || "";
    }
  }, [result, irView]);

  return (
    <aside
      className="w-[410px] max-w-[46vw] shrink-0 flex flex-col border-l min-h-0"
      style={{
        backgroundColor: "var(--bg-surface-1)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div
        className="h-[34px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
          <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)] truncate">
            PIPELINE INSPECTOR
          </span>
          {result && (
            <span className="text-[10.5px] font-mono-code text-[var(--text-muted)] whitespace-nowrap">
              {result.elapsedMs}ms
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          aria-label="Close Pipeline Inspector"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Stage Tabs */}
      <div
        className="flex items-center gap-1 px-2 py-1.5 border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        {(
          [
            ["tokens", `Tokens (${result?.tokens.length ?? 0})`],
            ["ast", `AST Tree (${result?.ast?.items?.length ?? 0})`],
            ["neno", `Neno Cards (${result?.ast?.items?.length ?? 0})`],
            ["ir", "IR & Targets"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className="px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: tab === id ? "var(--bg-surface-3)" : "transparent",
              color: tab === id ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            {label}
          </button>
        ))}
        {loading && (
          <span className="ml-auto text-[10.5px] font-mono-code text-[var(--accent-primary)]">updating…</span>
        )}
      </div>

      <div className="flex-1 overflow-auto min-h-0">
        {!result ? (
          <div className="p-4 text-xs text-[var(--text-muted)]">
            Open an <code>.aby</code> or <code>.abu</code> file to inspect its live Token Stream, AST, SSA, AbuyaMIR, .abyc, WAT, and LLVM IR.
          </div>
        ) : tab === "tokens" ? (
          <div className="divide-y" style={{ borderColor: "var(--border-hairline)" }}>
            {result.tokens.map((tok: TokenEntry, idx: number) => {
              const sp = tok.morph.sourceSpan;
              const tags: string[] = [];
              if (tok.morph.ownershipMarker) tags.push(tok.morph.ownershipMarker);
              if (tok.morph.atrClass) tags.push(`ATR:${tok.morph.atrClass}`);
              if (tok.morph.toneMetadata) tags.push(`Tone:${tok.morph.toneMetadata}`);
              if (tok.morph.effectMarker?.length) tags.push(`!{${tok.morph.effectMarker.join(",")}}`);
              return (
                <div
                  key={`${idx}-${sp.line}-${sp.col}`}
                  onClick={() =>
                    onHighlightSpan({
                      line: sp.line,
                      col: sp.col,
                      length: Math.max(1, tok.morph.lexeme.length),
                    })
                  }
                  className="px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[var(--bg-surface-2)] cursor-pointer text-[11.5px] font-mono-code"
                  style={{ borderColor: "var(--border-hairline)" }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] w-11 shrink-0 text-[var(--text-muted)]">{tok.kind}</span>
                    <span className="text-[var(--accent-primary)] font-medium truncate">
                      {tok.morph.lexeme || tok.value}
                    </span>
                    <span className="text-[10.5px] text-[var(--text-secondary)] truncate">
                      → {tok.morph.canonicalKeyword}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {tags.length > 0 && (
                      <span className="text-[10px] text-[var(--status-warn)]">{tags.join(" · ")}</span>
                    )}
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {sp.line}:{sp.col}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : tab === "ast" ? (
          <div className="p-2">
            <div className="flex items-center justify-between px-1 pb-1.5 text-[11px] text-[var(--text-muted)]">
              <span>Click any AST node to highlight its source span.</span>
              <button
                type="button"
                onClick={() => setTab("neno")}
                className="px-1.5 py-0.5 rounded text-[10px] font-mono-code bg-[var(--accent-subtle)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors cursor-pointer flex items-center gap-1"
              >
                <Eye className="w-3 h-3" />
                <span>Neno Cards</span>
              </button>
            </div>
            <AstTreeNode
              label="ProgramAst"
              node={result.ast}
              focusedFunction={focusedFunction}
              onSelectSpan={(sp) =>
                onHighlightSpan({
                  line: sp.line,
                  col: sp.col,
                  length: Math.max(1, sp.scalarEnd - sp.scalarStart),
                })
              }
            />
          </div>
        ) : tab === "neno" ? (
          <Neno
            ast={result.ast}
            onHighlightSpan={onHighlightSpan}
            focusedFunction={focusedFunction}
          />
        ) : (
          <div className="flex flex-col h-full min-h-0">
            <div
              className="flex flex-wrap items-center gap-1 p-2 border-b shrink-0"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              {(
                [
                  ["mir", "AbuyaMIR"],
                  ["ssa", "SSA IR"],
                  ["bytecode", ".abyc"],
                  ["wat", "WASM WAT"],
                  ["llvm", "LLVM IR"],
                  ["svg", "CFG Graph"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setIrView(id)}
                  className="px-2 py-0.5 rounded text-[11px] font-mono-code cursor-pointer transition-colors"
                  style={{
                    backgroundColor: irView === id ? "var(--accent-subtle)" : "var(--bg-surface-2)",
                    color: irView === id ? "var(--accent-primary)" : "var(--text-secondary)",
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {irView === "svg" ? (
              <div className="p-2 overflow-auto flex-1 bg-white">
                {result.ssaSvg ? (
                  <div dangerouslySetInnerHTML={{ __html: result.ssaSvg }} />
                ) : (
                  <p className="text-xs text-slate-600 p-2">No SSA CFG available for the current buffer.</p>
                )}
              </div>
            ) : (
              <pre className="p-3 m-0 text-[11.5px] leading-[1.55] font-mono-code text-[var(--text-primary)] whitespace-pre overflow-auto flex-1">
                {irContent}
              </pre>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
