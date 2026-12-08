import React from "react";
import { GitBranch, RefreshCw } from "lucide-react";
import type { GitStatusPayload } from "../types";

interface GitPanelProps {
  gitStatus: GitStatusPayload;
  onRefresh: () => void;
  onInitGit: () => Promise<void>;
  onOpenFile: (path: string) => void;
}

export const GitPanel: React.FC<GitPanelProps> = ({ gitStatus, onRefresh, onInitGit, onOpenFile }) => {
  return (
    <div className="flex flex-col h-full">
      <div
        className="h-[34px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)]">SOURCE CONTROL</span>
        <button
          type="button"
          onClick={onRefresh}
          className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] cursor-pointer"
          title="Refresh Git Status"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 border-b flex items-center justify-between" style={{ borderColor: "var(--border-hairline)" }}>
        <div className="flex items-center gap-2 text-xs">
          <GitBranch className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
          <span className="font-mono-code text-[var(--text-primary)]">{gitStatus.branch}</span>
        </div>
        {!gitStatus.gitAvailable && (
          <button
            type="button"
            onClick={() => void onInitGit()}
            className="px-2 py-1 rounded border text-[11px] cursor-pointer hover:bg-[var(--bg-surface-3)]"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-primary)",
            }}
          >
            git init
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {!gitStatus.gitAvailable ? (
          <p className="text-xs text-[var(--text-muted)] p-1 leading-relaxed">
            No <code>.git</code> repository initialized yet. Gutter diffs are still tracked against the last saved buffer snapshot, or initialize Git above.
          </p>
        ) : gitStatus.changes.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] p-1">Working tree clean.</p>
        ) : (
          <div className="space-y-0.5">
            {gitStatus.changes.map((c) => (
              <button
                key={c.path}
                type="button"
                onClick={() => onOpenFile(c.path)}
                className="w-full flex items-center justify-between px-2 py-1 rounded hover:bg-[var(--bg-surface-2)] text-xs cursor-pointer"
              >
                <span className="truncate text-[var(--text-secondary)] font-mono-code">{c.path}</span>
                <span
                  className="font-mono-code text-[11px] font-semibold shrink-0 ml-2"
                  style={{
                    color: c.status.includes("?") || c.status.includes("A") ? "var(--status-ok)" : "var(--status-warn)",
                  }}
                >
                  {c.status}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
