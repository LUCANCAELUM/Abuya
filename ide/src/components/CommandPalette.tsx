import React, { useEffect, useMemo, useState } from "react";
import { Command, FileCode2 } from "lucide-react";

export interface PaletteCommand {
  id: string;
  title: string;
  category: string;
  shortcut?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  mode: "commands" | "files";
  commands: PaletteCommand[];
  files: string[];
  onSelectFile: (path: string) => void;
  onClose: () => void;
}

function fuzzyScore(text: string, query: string): number {
  if (!query) return 1;
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (t.includes(q)) return 100 - t.indexOf(q);
  let qi = 0;
  let score = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      score += 2;
      qi += 1;
    }
  }
  return qi === q.length ? score : -1;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  mode: initialMode,
  commands,
  files,
  onSelectFile,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery(initialMode === "commands" ? ">" : "");
      setSelectedIndex(0);
    }
  }, [open, initialMode]);

  const isCommandMode = query.startsWith(">");
  const cleanQuery = isCommandMode ? query.slice(1).trim() : query.trim();

  const items = useMemo(() => {
    if (isCommandMode) {
      return commands
        .map((cmd) => ({ cmd, score: fuzzyScore(`${cmd.category}: ${cmd.title}`, cleanQuery) }))
        .filter((x) => x.score >= 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 30)
        .map((x) => ({ kind: "command" as const, cmd: x.cmd }));
    }
    return files
      .map((f) => ({ f, score: fuzzyScore(f, cleanQuery) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 35)
      .map((x) => ({ kind: "file" as const, file: x.f }));
  }, [isCommandMode, cleanQuery, commands, files]);

  useEffect(() => {
    if (selectedIndex >= items.length) {
      setSelectedIndex(Math.max(0, items.length - 1));
    }
  }, [items.length, selectedIndex]);

  if (!open) return null;

  const executeItem = (idx: number) => {
    const item = items[idx];
    if (!item) return;
    onClose();
    if (item.kind === "command") {
      item.cmd.run();
    } else {
      onSelectFile(item.file);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.55)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[580px] rounded-lg border overflow-hidden shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface-2)",
          borderColor: "var(--border-strong)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-2 px-3 py-2.5 border-b"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <Command className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                executeItem(selectedIndex);
              }
            }}
            placeholder="Ndik > mar chik, kata many fayil (Commands & Files)..."
            className="w-full bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none font-mono-code"
          />
        </div>

        <div className="max-h-[340px] overflow-y-auto py-1">
          {items.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">Onge chik kata fayil moromo.</div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === selectedIndex;
              if (item.kind === "command") {
                return (
                  <button
                    key={item.cmd.id}
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => executeItem(idx)}
                    className="w-full px-3 py-2 flex items-center justify-between text-left text-xs cursor-pointer"
                    style={{
                      backgroundColor: selected ? "var(--accent-subtle)" : "transparent",
                      color: selected ? "var(--text-primary)" : "var(--text-secondary)",
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-mono-code text-[var(--accent-primary)] shrink-0">
                        {item.cmd.category}
                      </span>
                      <span className="truncate text-[var(--text-primary)]">{item.cmd.title}</span>
                    </div>
                    {item.cmd.shortcut && (
                      <span className="font-mono-code text-[11px] text-[var(--text-muted)] shrink-0 ml-3">
                        {item.cmd.shortcut}
                      </span>
                    )}
                  </button>
                );
              }

              return (
                <button
                  key={item.file}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeItem(idx)}
                  className="w-full px-3 py-2 flex items-center gap-2 text-left text-xs cursor-pointer"
                  style={{
                    backgroundColor: selected ? "var(--accent-subtle)" : "transparent",
                    color: selected ? "var(--text-primary)" : "var(--text-secondary)",
                  }}
                >
                  <FileCode2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                  <span className="font-mono-code truncate text-[var(--text-primary)]">{item.file}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
