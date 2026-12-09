import React from "react";
import { AlertTriangle, Bell, GitBranch, XCircle } from "lucide-react";

interface StatusBarProps {
  branch: string;
  errorCount: number;
  warningCount: number;
  cursorLine: number;
  cursorCol: number;
  activeFile: string;
  wordWrap: boolean;
  fontSize: number;
  running: boolean;
  inspecting: boolean;
  notificationsCount: number;
  onClickGit: () => void;
  onClickProblems: () => void;
  onClickGoToLine: () => void;
  onToggleWordWrap: () => void;
  onToggleNotifications: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  branch,
  errorCount,
  warningCount,
  cursorLine,
  cursorCol,
  activeFile,
  wordWrap,
  fontSize,
  running,
  inspecting,
  notificationsCount,
  onClickGit,
  onClickProblems,
  onClickGoToLine,
  onToggleWordWrap,
  onToggleNotifications,
}) => {
  const isLegacy = activeFile.endsWith(".abu");

  return (
    <footer
      data-testid="vscode-status-bar"
      className="flex h-6 shrink-0 items-center justify-between border-t border-[#1F242D] bg-[#0B0F15] px-2 font-mono text-[10px] text-slate-300 select-none"
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="statusbar-git"
          onClick={onClickGit}
          title="Open Source Control & GitHub Sync"
          className="inline-flex h-5 items-center gap-1 rounded bg-[#2DD4BF]/15 px-1.5 font-semibold text-[#2DD4BF] hover:bg-[#2DD4BF]/25"
        >
          <GitBranch size={10} />
          <span>{branch || "no-git"}</span>
        </button>

        <button
          type="button"
          data-testid="statusbar-problems"
          onClick={onClickProblems}
          title="Toggle Problems panel"
          className="inline-flex items-center gap-2 rounded px-1.5 py-0.5 hover:bg-[#161A21]"
        >
          <span className={`inline-flex items-center gap-0.5 ${errorCount > 0 ? "text-rose-400" : "text-slate-400"}`}>
            <XCircle size={10} />
            <span>{errorCount}</span>
          </span>
          <span className={`inline-flex items-center gap-0.5 ${warningCount > 0 ? "text-amber-300" : "text-slate-400"}`}>
            <AlertTriangle size={10} />
            <span>{warningCount}</span>
          </span>
        </button>

        {(running || inspecting) && (
          <span className="text-[#2DD4BF]">
            {running ? "Running .abyc..." : "Analyzing AST/SSA..."}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          data-testid="statusbar-linecol"
          onClick={onClickGoToLine}
          title="Go to Line/Column (Ctrl+G)"
          className="rounded px-1.5 py-0.5 tabular-nums hover:bg-[#161A21] hover:text-[#2DD4BF]"
        >
          Ln {cursorLine}, Col {cursorCol}
        </button>
        <span className="hidden text-slate-400 sm:inline">Spaces: 4</span>
        <span className="hidden text-slate-400 sm:inline">UTF-8</span>
        <span className="hidden text-slate-400 md:inline">LF</span>
        <button
          type="button"
          data-testid="statusbar-wordwrap"
          onClick={onToggleWordWrap}
          title="Toggle Word Wrap (Alt+Z)"
          className="hidden rounded px-1.5 py-0.5 text-slate-400 hover:bg-[#161A21] hover:text-slate-200 sm:inline"
        >
          Wrap: {wordWrap ? "On" : "Off"}
        </button>
        <span className="hidden text-slate-400 md:inline">{fontSize}px</span>
        <span className="font-semibold text-sky-300">
          {isLegacy ? "Abuya Legacy (.abu)" : "Abuya (.aby)"}
        </span>
        <button
          type="button"
          data-testid="statusbar-notifications"
          onClick={onToggleNotifications}
          title="Notifications"
          className="relative inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-slate-400 hover:bg-[#161A21] hover:text-[#2DD4BF]"
        >
          <Bell size={10} />
          {notificationsCount > 0 && (
            <span className="text-[9px] text-[#2DD4BF]">{notificationsCount}</span>
          )}
        </button>
      </div>
    </footer>
  );
};
