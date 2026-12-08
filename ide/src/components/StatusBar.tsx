import React from "react";
import { GitBranch, AlertCircle, CheckCircle2, Puzzle } from "lucide-react";
import type { CompileTargetOption, GutterDiffHunk } from "../types";

interface StatusBarProps {
  branch: string;
  gitAvailable: boolean;
  activeDiff: GutterDiffHunk;
  errorCount: number;
  warningCount: number;
  cursor: { line: number; col: number };
  target: CompileTargetOption;
  capabilities: string[];
  pluginCount: number;
  notification: string | null;
  onOpenProblems: () => void;
  onOpenPlugins: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  branch,
  gitAvailable,
  activeDiff,
  errorCount,
  warningCount,
  cursor,
  target,
  capabilities,
  pluginCount,
  notification,
  onOpenProblems,
  onOpenPlugins,
}) => {
  const diffTotal = activeDiff.added.length + activeDiff.modified.length + activeDiff.deleted.length;

  return (
    <footer
      className="h-[24px] shrink-0 px-3 flex items-center justify-between border-t text-[11px] font-mono-code select-none"
      style={{
        backgroundColor: "var(--bg-surface-1)",
        borderColor: "var(--border-hairline)",
        color: "var(--text-secondary)",
      }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="flex items-center gap-1 whitespace-nowrap">
          <GitBranch className="w-3 h-3 text-[var(--accent-primary)]" />
          <span>{gitAvailable ? branch : "snapshot"}</span>
          {diffTotal > 0 && (
            <span className="text-[var(--text-muted)]">
              (+{activeDiff.added.length} ~{activeDiff.modified.length} -{activeDiff.deleted.length})
            </span>
          )}
        </span>

        <button
          type="button"
          onClick={onOpenProblems}
          className="flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
        >
          {errorCount > 0 ? (
            <AlertCircle className="w-3 h-3 text-[var(--status-error)]" />
          ) : (
            <CheckCircle2 className="w-3 h-3 text-[var(--status-ok)]" />
          )}
          <span>
            {errorCount} err · {warningCount} warn
          </span>
        </button>

        {notification && (
          <span className="text-[var(--accent-primary)] truncate hidden md:inline">{notification}</span>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span className="hidden sm:inline text-[var(--text-muted)]">
          !{`{${capabilities.join(", ")}}`}
        </span>
        <span>target:{target}</span>
        <span>
          Ln {cursor.line}, Col {cursor.col}
        </span>
        <span className="hidden sm:inline">UTF-8 · NFC</span>
        <button
          type="button"
          onClick={onOpenPlugins}
          className="flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
          title="Loaded Plugins"
        >
          <Puzzle className="w-3 h-3 text-[var(--accent-primary)]" />
          <span>{pluginCount}</span>
        </button>
      </div>
    </footer>
  );
};
