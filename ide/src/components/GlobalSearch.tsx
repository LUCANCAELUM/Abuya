import React, { useState } from "react";
import { Search, ReplaceAll } from "lucide-react";

interface SearchMatch {
  file: string;
  line: number;
  col: number;
  preview: string;
  matchText: string;
}

interface GlobalSearchProps {
  onJumpToMatch: (file: string, line: number, col: number) => void;
  onWorkspaceChanged: () => void;
}

export const GlobalSearch: React.FC<GlobalSearchProps> = ({ onJumpToMatch, onWorkspaceChanged }) => {
  const [query, setQuery] = useState("");
  const [replaceWith, setReplaceWith] = useState("");
  const [isRegex, setIsRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [totalFiles, setTotalFiles] = useState(0);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const runSearch = async (applyReplace = false) => {
    if (!query) {
      setMatches([]);
      return;
    }
    setLoading(true);
    setError("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/ide/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          isRegex,
          caseSensitive,
          wholeWord,
          replaceWith: applyReplace ? replaceWith : undefined,
          apply: applyReplace,
        }),
      });
      const data = (await res.json()) as {
        matches?: SearchMatch[];
        totalFiles?: number;
        replacedCount?: number;
        error?: string;
      };
      if (data.error) {
        setError(data.error);
      } else {
        setMatches(data.matches ?? []);
        setTotalFiles(data.totalFiles ?? 0);
        if (applyReplace) {
          setStatusMsg(`Replaced ${data.replacedCount ?? 0} occurrences across ${data.totalFiles ?? 0} files.`);
          onWorkspaceChanged();
          void runSearch(false);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div
        className="h-[34px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)]">SEARCH & REPLACE</span>
      </div>

      <div className="p-2.5 space-y-2 border-b shrink-0" style={{ borderColor: "var(--border-hairline)" }}>
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void runSearch(false);
            }}
            placeholder="Search across workspace..."
            className="flex-1 h-[26px] px-2 rounded border text-xs font-mono-code focus:outline-none"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-primary)",
            }}
          />
          <button
            type="button"
            onClick={() => void runSearch(false)}
            className="h-[26px] px-2 rounded border text-xs cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-primary)",
            }}
            title="Run Search"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <input
            type="text"
            value={replaceWith}
            onChange={(e) => setReplaceWith(e.target.value)}
            placeholder="Replace with..."
            className="flex-1 h-[26px] px-2 rounded border text-xs font-mono-code focus:outline-none"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-primary)",
            }}
          />
          <button
            type="button"
            onClick={() => void runSearch(true)}
            disabled={!query || matches.length === 0}
            className="h-[26px] px-2 rounded border text-xs cursor-pointer disabled:opacity-40"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-primary)",
            }}
            title="Replace All Matches"
          >
            <ReplaceAll className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {[
            { active: caseSensitive, toggle: () => setCaseSensitive((v) => !v), label: "Aa", title: "Case Sensitive" },
            { active: wholeWord, toggle: () => setWholeWord((v) => !v), label: "ab", title: "Whole Word" },
            { active: isRegex, toggle: () => setIsRegex((v) => !v), label: ".*", title: "Regular Expression" },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={opt.toggle}
              className="px-2 py-0.5 rounded border text-[11px] font-mono-code cursor-pointer"
              style={{
                backgroundColor: opt.active ? "var(--accent-subtle)" : "var(--bg-canvas)",
                borderColor: opt.active ? "var(--accent-primary)" : "var(--border-hairline)",
                color: opt.active ? "var(--accent-primary)" : "var(--text-secondary)",
              }}
              title={opt.title}
            >
              {opt.label}
            </button>
          ))}
          {matches.length > 0 && (
            <span className="ml-auto text-[11px] font-mono-code text-[var(--text-muted)]">
              {matches.length} / {totalFiles}f
            </span>
          )}
        </div>

        {error && <div className="text-[11px] text-[var(--status-error)]">{error}</div>}
        {statusMsg && <div className="text-[11px] text-[var(--status-ok)]">{statusMsg}</div>}
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {loading ? (
          <div className="p-3 text-xs text-[var(--text-muted)]">Searching…</div>
        ) : matches.length === 0 ? (
          <div className="p-3 text-xs text-[var(--text-muted)]">
            {query ? "No matches found." : "Enter a query and press Enter to search all files."}
          </div>
        ) : (
          matches.map((m, idx) => (
            <button
              key={`${m.file}:${m.line}:${m.col}:${idx}`}
              type="button"
              onClick={() => onJumpToMatch(m.file, m.line, m.col)}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-surface-2)] cursor-pointer border-b"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <div className="flex items-center justify-between text-[11px] font-mono-code">
                <span className="text-[var(--accent-primary)] truncate">{m.file}</span>
                <span className="text-[var(--text-muted)] shrink-0">
                  {m.line}:{m.col}
                </span>
              </div>
              <div className="text-[11.5px] font-mono-code text-[var(--text-secondary)] truncate mt-0.5">
                {m.preview}
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
