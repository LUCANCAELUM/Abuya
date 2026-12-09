import React, { useEffect, useMemo, useRef, useState } from "react";
import { Command, FileCode2, Hash, Search, X } from "lucide-react";
import type { AbuyaDocumentSymbol, FlatWorkspaceFile } from "../language/vscodeHelpers";

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  initialPrefix?: string;
  onClose: () => void;
  commands: PaletteCommand[];
  files: FlatWorkspaceFile[];
  symbols: AbuyaDocumentSymbol[];
  onOpenFile: (path: string) => void;
  onJumpToLine: (line: number, col?: number) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  initialPrefix = ">",
  onClose,
  commands,
  files,
  symbols,
  onOpenFile,
  onJumpToLine,
}) => {
  const [query, setQuery] = useState(initialPrefix);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery(initialPrefix);
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open, initialPrefix]);

  const mode = useMemo<"command" | "symbol" | "line" | "file">(() => {
    if (query.startsWith(">")) return "command";
    if (query.startsWith("@")) return "symbol";
    if (query.startsWith(":")) return "line";
    return "file";
  }, [query]);

  const term = useMemo(() => {
    if (mode === "file") return query.trim().toLowerCase();
    return query.slice(1).trim().toLowerCase();
  }, [mode, query]);

  const items = useMemo(() => {
    if (mode === "command") {
      return commands
        .filter((c) => !term || `${c.category}: ${c.label}`.toLowerCase().includes(term))
        .map((c) => ({
          id: `cmd:${c.id}`,
          title: `${c.category}: ${c.label}`,
          subtitle: c.shortcut ?? "",
          kind: "command" as const,
          run: () => {
            onClose();
            c.action();
          },
        }));
    }
    if (mode === "symbol") {
      return symbols
        .filter((s) => !term || s.name.toLowerCase().includes(term) || s.detail.toLowerCase().includes(term))
        .map((s) => ({
          id: `sym:${s.name}:${s.line}`,
          title: s.name,
          subtitle: `${s.kind} · Ln ${s.line}`,
          kind: "symbol" as const,
          run: () => {
            onClose();
            onJumpToLine(s.line, s.col);
          },
        }));
    }
    if (mode === "line") {
      const n = Number.parseInt(term, 10);
      if (Number.isFinite(n) && n >= 1) {
        return [
          {
            id: `line:${n}`,
            title: `Go to Line ${n}`,
            subtitle: "Enter to jump",
            kind: "line" as const,
            run: () => {
              onClose();
              onJumpToLine(n, 1);
            },
          },
        ];
      }
      return [
        {
          id: "line:hint",
          title: "Type a line number (e.g. :25) to jump",
          subtitle: "",
          kind: "line" as const,
          run: () => {},
        },
      ];
    }
    return files
      .filter((f) => !term || f.path.toLowerCase().includes(term) || f.name.toLowerCase().includes(term))
      .slice(0, 60)
      .map((f) => ({
        id: `file:${f.path}`,
        title: f.name,
        subtitle: f.path,
        kind: "file" as const,
        run: () => {
          onClose();
          onOpenFile(f.path);
        },
      }));
  }, [commands, files, mode, onClose, onJumpToLine, onOpenFile, symbols, term]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => (items.length > 0 ? (i + 1) % items.length : 0));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
      return;
    }
    if (e.key === "Enter" && items[selectedIdx]) {
      e.preventDefault();
      items[selectedIdx].run();
    }
  };

  return (
    <div
      data-testid="command-palette-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-14"
      onClick={onClose}
    >
      <div
        data-testid="command-palette-modal"
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[#2A313D] bg-[#101318] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[#1F242D] bg-[#0A0D12] px-3 py-2">
          {mode === "command" ? (
            <Command size={14} className="text-[#2DD4BF]" />
          ) : mode === "symbol" ? (
            <Hash size={14} className="text-amber-300" />
          ) : (
            <Search size={14} className="text-sky-300" />
          )}
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type file name, '>' commands, '@' symbols, or ':line'..."
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <div className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
            <button
              type="button"
              onClick={() => setQuery("")}
              className={`rounded px-1.5 py-0.5 ${mode === "file" ? "bg-[#161A21] text-[#2DD4BF]" : "hover:text-slate-300"}`}
            >
              Files
            </button>
            <button
              type="button"
              onClick={() => setQuery(">")}
              className={`rounded px-1.5 py-0.5 ${mode === "command" ? "bg-[#161A21] text-[#2DD4BF]" : "hover:text-slate-300"}`}
            >
              &gt;Cmd
            </button>
            <button
              type="button"
              onClick={() => setQuery("@")}
              className={`rounded px-1.5 py-0.5 ${mode === "symbol" ? "bg-[#161A21] text-[#2DD4BF]" : "hover:text-slate-300"}`}
            >
              @Sym
            </button>
            <button
              type="button"
              onClick={() => setQuery(":")}
              className={`rounded px-1.5 py-0.5 ${mode === "line" ? "bg-[#161A21] text-[#2DD4BF]" : "hover:text-slate-300"}`}
            >
              :Ln
            </button>
            <button type="button" onClick={onClose} className="ml-1 text-slate-400 hover:text-slate-200">
              <X size={13} />
            </button>
          </div>
        </div>

        <div className="max-h-72 overflow-auto p-1">
          {items.length === 0 ? (
            <div className="px-3 py-4 text-center font-mono text-xs text-slate-500">
              No matching results.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={item.run}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left font-mono text-xs transition ${
                  idx === selectedIdx
                    ? "bg-[#161A21] text-[#2DD4BF]"
                    : "text-slate-200 hover:bg-[#161A21]/60"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {item.kind === "file" && <FileCode2 size={12} className="shrink-0 text-sky-300" />}
                  {item.kind === "symbol" && <Hash size={12} className="shrink-0 text-amber-300" />}
                  {item.kind === "command" && <Command size={12} className="shrink-0 text-[#2DD4BF]" />}
                  <span className="truncate">{item.title}</span>
                </span>
                {item.subtitle && (
                  <span className="shrink-0 text-[10px] text-slate-400">{item.subtitle}</span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
