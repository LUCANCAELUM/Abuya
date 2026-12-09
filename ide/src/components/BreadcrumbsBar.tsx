import React, { useState } from "react";
import { ChevronRight, Code2, FileCode2, Hash } from "lucide-react";
import { findEnclosingSymbol, type AbuyaDocumentSymbol } from "../language/vscodeHelpers";

interface BreadcrumbsBarProps {
  activeFile: string;
  cursorLine: number;
  symbols: AbuyaDocumentSymbol[];
  onJumpToSymbol: (line: number, col: number) => void;
}

export const BreadcrumbsBar: React.FC<BreadcrumbsBarProps> = ({
  activeFile,
  cursorLine,
  symbols,
  onJumpToSymbol,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const parts = activeFile.split("/").filter(Boolean);
  const enclosing = findEnclosingSymbol(symbols, cursorLine);

  return (
    <div
      data-testid="breadcrumbs-bar"
      className="relative flex h-6 shrink-0 items-center justify-between border-b border-[#1F242D] bg-[#0B0E14] px-3 font-mono text-[11px] text-slate-400"
    >
      <div className="flex min-w-0 items-center gap-1 overflow-hidden">
        {parts.map((seg, idx) => {
          const isLast = idx === parts.length - 1;
          return (
            <React.Fragment key={`${seg}-${idx}`}>
              {idx > 0 && <ChevronRight size={11} className="shrink-0 text-slate-600" />}
              <span
                className={`inline-flex items-center gap-1 truncate ${
                  isLast ? "text-slate-200" : "text-slate-400"
                }`}
              >
                {isLast && <FileCode2 size={11} className="shrink-0 text-[#2DD4BF]" />}
                <span>{seg}</span>
              </span>
            </React.Fragment>
          );
        })}

        {enclosing && (
          <>
            <ChevronRight size={11} className="shrink-0 text-slate-600" />
            <button
              type="button"
              data-testid="breadcrumb-symbol-btn"
              onClick={() => setDropdownOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-amber-300 hover:bg-[#161A21]"
            >
              <Code2 size={11} />
              <span>{enclosing.name}()</span>
            </button>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => setDropdownOpen((v) => !v)}
        className="shrink-0 text-[10px] text-slate-500 hover:text-[#2DD4BF]"
      >
        {symbols.length} symbols
      </button>

      {dropdownOpen && symbols.length > 0 && (
        <div
          data-testid="breadcrumb-symbol-menu"
          className="absolute top-6 left-12 z-30 max-h-56 w-64 overflow-auto rounded border border-[#2A313D] bg-[#101318] p-1 shadow-xl"
        >
          {symbols.map((sym, i) => (
            <button
              key={`${sym.name}-${i}`}
              type="button"
              onClick={() => {
                setDropdownOpen(false);
                onJumpToLineAndClose(sym);
              }}
              className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] text-slate-200 hover:bg-[#161A21] hover:text-[#2DD4BF]"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Hash size={10} className="shrink-0 text-amber-300" />
                <span className="truncate">{sym.name}</span>
              </span>
              <span className="text-[10px] text-slate-500">Ln {sym.line}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  function onJumpToLineAndClose(sym: AbuyaDocumentSymbol) {
    onJumpToSymbol(sym.line, sym.col);
  }
};
