import React, { useCallback, useEffect, useMemo, useState } from "react";
import { GitBranch, GitCommit, RefreshCw, Maximize2, X, FileDiff } from "lucide-react";
import {
  computeCommitGraphLayout,
  type GitCommitDetail,
  type GitCommitFileChange,
  type GitCommitSummary,
} from "../language/gitGraph";
import type { GitStatusPayload } from "../types";

interface GitPanelProps {
  gitStatus: GitStatusPayload;
  onRefresh: () => void;
  onInitGit: () => Promise<void>;
  onOpenFile: (path: string) => void;
  onNotice?: (msg: string) => void;
}

interface CommitFileDiffState {
  hash: string;
  path: string;
  diff: string;
  snapshotPreview: string;
  truncated?: boolean;
}

const LANE_COLORS = ["#14B8A6", "#60A5FA", "#F59E0B", "#C084FC", "#22C55E", "#F472B6"];

function formatCommitDate(dateIso: string): string {
  if (!dateIso) return "";
  const dt = new Date(dateIso);
  if (Number.isNaN(dt.getTime())) return dateIso.slice(0, 10);
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return dt.toISOString().slice(0, 10);
}

export const GitPanel: React.FC<GitPanelProps> = ({
  gitStatus,
  onRefresh,
  onInitGit,
  onOpenFile,
  onNotice,
}) => {
  const [commitMessage, setCommitMessage] = useState("");
  const [committing, setCommitting] = useState(false);
  const [commits, setCommits] = useState<GitCommitSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [commitDetail, setCommitDetail] = useState<(GitCommitDetail & {
    files: Array<GitCommitFileChange & { additions?: number; deletions?: number }>;
  }) | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);
  const [fileDiff, setFileDiff] = useState<CommitFileDiffState | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [expandedDiffModal, setExpandedDiffModal] = useState(false);
  const [gitError, setGitError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setGitError(null);
    try {
      const res = await fetch("/api/ide/git/history?limit=40");
      if (!res.ok) return;
      const data = (await res.json()) as {
        gitAvailable: boolean;
        commits: GitCommitSummary[];
        error?: string;
      };
      setCommits(Array.isArray(data.commits) ? data.commits : []);
      if (data.error) setGitError(data.error);
    } catch {
      // ignore network error
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, gitStatus.gitAvailable, gitStatus.branch, gitStatus.changes.length]);

  const loadCommitFileDiff = useCallback(async (hash: string, relPath: string) => {
    setSelectedDiffFile(relPath);
    setDiffLoading(true);
    try {
      const res = await fetch(
        `/api/ide/git/commit/${encodeURIComponent(hash)}/diff?path=${encodeURIComponent(relPath)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as CommitFileDiffState;
      setFileDiff(data);
    } finally {
      setDiffLoading(false);
    }
  }, []);

  const handleSelectCommit = useCallback(
    async (hash: string) => {
      setSelectedHash(hash);
      setDetailLoading(true);
      setFileDiff(null);
      setSelectedDiffFile(null);
      try {
        const res = await fetch(`/api/ide/git/commit/${encodeURIComponent(hash)}`);
        if (!res.ok) return;
        const data = (await res.json()) as GitCommitDetail & {
          files: Array<GitCommitFileChange & { additions?: number; deletions?: number }>;
        };
        setCommitDetail(data);
        if (data.files && data.files.length > 0) {
          void loadCommitFileDiff(data.hash, data.files[0].path);
        }
      } finally {
        setDetailLoading(false);
      }
    },
    [loadCommitFileDiff],
  );

  const handleCommit = async (initIfNeeded = false) => {
    const msg = commitMessage.trim() || (initIfNeeded ? "Initial Abuya repository commit" : "");
    if (!msg) {
      setGitError("Enter a commit message first.");
      return;
    }
    setCommitting(true);
    setGitError(null);
    try {
      const res = await fetch("/api/ide/git/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, initIfNeeded }),
      });
      const data = (await res.json()) as { ok: boolean; hash?: string; error?: string };
      if (!res.ok || !data.ok) {
        setGitError(data.error || "Commit failed.");
        return;
      }
      setCommitMessage("");
      onNotice?.(`Committed ${data.hash ?? ""}: ${msg}`);
      onRefresh();
      await loadHistory();
      if (data.hash) {
        const resHist = await fetch("/api/ide/git/history?limit=10");
        if (resHist.ok) {
          const histData = (await resHist.json()) as { commits: GitCommitSummary[] };
          if (histData.commits?.[0]) {
            void handleSelectCommit(histData.commits[0].hash);
          }
        }
      }
    } finally {
      setCommitting(false);
    }
  };

  const graphLayout = useMemo(() => computeCommitGraphLayout(commits), [commits]);
  const laneStep = 14;
  const rowHeight = 36;
  const svgWidth = Math.max(24, graphLayout.maxLanes * laneStep + 10);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div
        className="h-[34px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)]">SOURCE CONTROL</span>
        <button
          type="button"
          onClick={() => {
            onRefresh();
            void loadHistory();
          }}
          className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] cursor-pointer"
          title="Refresh Git Status & Commit Tree"
          aria-label="Refresh Git Status"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Branch & Commit Box */}
      <div className="p-2.5 border-b space-y-2 shrink-0" style={{ borderColor: "var(--border-hairline)" }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs min-w-0">
            <GitBranch className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
            <span className="font-mono-code text-[var(--text-primary)] truncate">{gitStatus.branch}</span>
          </div>
          {!gitStatus.gitAvailable && (
            <button
              type="button"
              onClick={() => void onInitGit()}
              data-testid="git-init-btn"
              className="px-2 py-0.5 rounded border text-[11px] cursor-pointer hover:bg-[var(--bg-surface-3)] whitespace-nowrap"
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

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleCommit(!gitStatus.gitAvailable);
              }
            }}
            placeholder={gitStatus.gitAvailable ? "Commit message…" : "Init & commit message…"}
            aria-label="Commit message"
            data-testid="git-commit-input"
            className="flex-1 min-w-0 px-2 py-1 rounded border text-[11.5px] bg-[var(--bg-surface-2)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            style={{ borderColor: "var(--border-hairline)" }}
          />
          <button
            type="button"
            disabled={committing}
            onClick={() => void handleCommit(!gitStatus.gitAvailable)}
            data-testid="git-commit-btn"
            className="px-2.5 py-1 rounded text-[11px] font-medium text-white cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            style={{ backgroundColor: "var(--accent-primary)" }}
          >
            {committing ? "…" : gitStatus.gitAvailable ? "Commit" : "Init & Commit"}
          </button>
        </div>

        {gitError && (
          <div className="text-[11px] text-[var(--status-error)] leading-snug">{gitError}</div>
        )}
      </div>

      {/* Scrollable Sections: Working Changes + Commit History Tree + Commit Details */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        {/* Working Changes */}
        <div className="p-2 border-b shrink-0" style={{ borderColor: "var(--border-hairline)" }}>
          <div className="px-1 pb-1 flex items-center justify-between text-[10.5px] font-medium text-[var(--text-muted)]">
            <span>Working Tree Changes</span>
            <span className="font-mono-code tabular-nums">{gitStatus.changes.length}</span>
          </div>
          {!gitStatus.gitAvailable ? (
            <p className="text-[11px] text-[var(--text-muted)] px-1 leading-relaxed">
              Initialize Git above or create an initial commit to inspect branch history and diffs.
            </p>
          ) : gitStatus.changes.length === 0 ? (
            <p className="text-[11px] text-[var(--text-muted)] px-1">Working tree clean.</p>
          ) : (
            <div className="max-h-[110px] overflow-y-auto space-y-0.5">
              {gitStatus.changes.map((c) => (
                <button
                  key={c.path}
                  type="button"
                  onClick={() => onOpenFile(c.path)}
                  className="w-full flex items-center justify-between px-1.5 py-0.5 rounded hover:bg-[var(--bg-surface-2)] text-[11.5px] cursor-pointer"
                >
                  <span className="truncate text-[var(--text-secondary)] font-mono-code">{c.path}</span>
                  <span
                    className="font-mono-code text-[10.5px] font-semibold shrink-0 ml-2"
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

        {/* Commit History Tree Panel */}
        <div
          className="flex flex-col border-b shrink-0"
          style={{ borderColor: "var(--border-hairline)" }}
          data-testid="git-commit-history-panel"
        >
          <div
            className="px-3 py-1.5 flex items-center justify-between border-b bg-[var(--bg-surface-2)]"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[var(--text-secondary)]">
              <GitCommit className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>Commit History Tree</span>
            </div>
            <span className="text-[10.5px] font-mono-code tabular-nums text-[var(--text-muted)]">
              {historyLoading ? "loading…" : `${commits.length} commits`}
            </span>
          </div>

          {commits.length === 0 ? (
            <div className="p-3 text-[11px] text-[var(--text-muted)] leading-relaxed">
              {gitStatus.gitAvailable
                ? "No commits yet. Enter a message above to record your first commit."
                : "No repository history yet."}
            </div>
          ) : (
            <div className="relative max-h-[210px] overflow-y-auto" data-testid="git-commit-tree-list">
              {/* Background Continuous SVG DAG Edges */}
              <svg
                width={svgWidth}
                height={graphLayout.rows.length * rowHeight}
                className="absolute top-0 left-1 pointer-events-none"
                aria-hidden="true"
              >
                {graphLayout.edges.map((edge, idx) => {
                  const x1 = edge.fromLane * laneStep + 10;
                  const y1 = edge.fromRow * rowHeight + rowHeight / 2;
                  const x2 = edge.toLane * laneStep + 10;
                  const y2 = edge.toRow * rowHeight + rowHeight / 2;
                  const color = LANE_COLORS[edge.colorIndex % LANE_COLORS.length];
                  if (x1 === x2) {
                    return (
                      <line
                        key={`${idx}-${edge.fromRow}-${edge.toRow}`}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={color}
                        strokeWidth="1.6"
                        strokeOpacity="0.8"
                      />
                    );
                  }
                  const midY = (y1 + y2) / 2;
                  return (
                    <path
                      key={`${idx}-${edge.fromRow}-${edge.toRow}`}
                      d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                      fill="none"
                      stroke={color}
                      strokeWidth="1.6"
                      strokeOpacity="0.85"
                      strokeDasharray={edge.isMerge ? "3 2" : undefined}
                    />
                  );
                })}

                {graphLayout.rows.map((row) => {
                  const cx = row.lane * laneStep + 10;
                  const cy = row.rowIndex * rowHeight + rowHeight / 2;
                  const color = LANE_COLORS[row.colorIndex % LANE_COLORS.length];
                  const isSelected = selectedHash === row.commit.hash;
                  return (
                    <g key={row.commit.hash}>
                      {isSelected && (
                        <circle cx={cx} cy={cy} r="6.5" fill="none" stroke={color} strokeWidth="1.2" strokeOpacity="0.7" />
                      )}
                      <circle
                        cx={cx}
                        cy={cy}
                        r="3.5"
                        fill={isSelected ? color : "var(--bg-surface-1)"}
                        stroke={color}
                        strokeWidth="1.8"
                      />
                    </g>
                  );
                })}
              </svg>

              {graphLayout.rows.map((row) => {
                const c = row.commit;
                const isSelected = selectedHash === c.hash;
                return (
                  <button
                    key={c.hash}
                    type="button"
                    onClick={() => void handleSelectCommit(c.hash)}
                    data-testid={`git-commit-row-${c.shortHash}`}
                    style={{
                      height: `${rowHeight}px`,
                      paddingLeft: `${svgWidth + 8}px`,
                      backgroundColor: isSelected ? "var(--accent-subtle)" : undefined,
                    }}
                    className="w-full pr-2.5 flex flex-col justify-center text-left hover:bg-[var(--bg-surface-2)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span
                        className="text-[11.5px] font-medium truncate"
                        style={{ color: isSelected ? "var(--text-primary)" : "var(--text-primary)" }}
                      >
                        {c.subject}
                      </span>
                      <span className="font-mono-code tabular-nums text-[10px] text-[var(--accent-primary)] shrink-0">
                        {c.shortHash}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)] truncate">
                      <span>{c.author}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatCommitDate(c.dateIso)}</span>
                      {c.refs.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-code text-[var(--accent-primary)] truncate">
                            {c.refs[0]}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Commit Inspector & Changed Files at That Point in Time */}
        {selectedHash && (
          <div className="flex-1 min-h-0 flex flex-col p-2.5 space-y-2" data-testid="git-commit-detail">
            {detailLoading ? (
              <div className="text-[11px] text-[var(--text-muted)]">Loading commit snapshot…</div>
            ) : commitDetail ? (
              <>
                <div className="space-y-0.5 pb-1.5 border-b" style={{ borderColor: "var(--border-hairline)" }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-code text-[11px] font-semibold text-[var(--accent-primary)]">
                      {commitDetail.shortHash}
                    </span>
                    <span className="text-[10.5px] text-[var(--text-muted)] truncate">
                      {commitDetail.author} · {formatCommitDate(commitDetail.dateIso)}
                    </span>
                  </div>
                  <div className="text-[11.5px] font-medium text-[var(--text-primary)] break-words">
                    {commitDetail.subject}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] font-medium text-[var(--text-muted)] mb-1 flex items-center justify-between">
                    <span>Files Changed at Commit</span>
                    <span className="font-mono-code tabular-nums">{commitDetail.files.length}</span>
                  </div>
                  <div className="max-h-[120px] overflow-y-auto space-y-0.5">
                    {commitDetail.files.map((f) => {
                      const active = selectedDiffFile === f.path;
                      return (
                        <button
                          key={`${f.status}-${f.path}`}
                          type="button"
                          onClick={() => void loadCommitFileDiff(commitDetail.hash, f.path)}
                          data-testid={`git-commit-file-${f.path}`}
                          className="w-full flex items-center justify-between px-1.5 py-1 rounded text-[11px] cursor-pointer hover:bg-[var(--bg-surface-2)]"
                          style={{ backgroundColor: active ? "var(--accent-subtle)" : undefined }}
                        >
                          <span className="truncate font-mono-code text-[var(--text-secondary)]">
                            {f.path}
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0 ml-2 font-mono-code tabular-nums text-[10px]">
                            {typeof f.additions === "number" && (
                              <span className="text-[var(--status-ok)]">+{f.additions}</span>
                            )}
                            {typeof f.deletions === "number" && (
                              <span className="text-[var(--status-error)]">-{f.deletions}</span>
                            )}
                            <span
                              className="font-semibold"
                              style={{
                                color:
                                  f.status === "A"
                                    ? "var(--status-ok)"
                                    : f.status === "D"
                                      ? "var(--status-error)"
                                      : "var(--status-warn)",
                              }}
                            >
                              {f.status}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Inline Diff Viewer for Selected File */}
                {selectedDiffFile && (
                  <div
                    className="flex flex-col border rounded overflow-hidden"
                    style={{ borderColor: "var(--border-hairline)", backgroundColor: "var(--bg-canvas)" }}
                    data-testid="git-commit-diff-viewer"
                  >
                    <div
                      className="px-2 py-1 border-b flex items-center justify-between gap-2 text-[10.5px]"
                      style={{ borderColor: "var(--border-hairline)", backgroundColor: "var(--bg-surface-2)" }}
                    >
                      <span className="font-mono-code truncate text-[var(--text-secondary)] flex items-center gap-1">
                        <FileDiff className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
                        <span className="truncate">{selectedDiffFile}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedDiffModal(true)}
                        className="p-0.5 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                        title="Expand Full Commit Diff"
                        aria-label="Expand Full Commit Diff"
                      >
                        <Maximize2 className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="max-h-[160px] overflow-auto p-1.5 font-mono-code text-[10.5px] leading-[1.45]">
                      {diffLoading ? (
                        <div className="text-[var(--text-muted)] p-1">Loading file diff…</div>
                      ) : fileDiff?.diff ? (
                        fileDiff.diff.split(/\r?\n/).map((line, idx) => (
                          <div
                            key={idx}
                            className="whitespace-pre px-1"
                            style={{
                              color:
                                line.startsWith("+") && !line.startsWith("+++")
                                  ? "#22C55E"
                                  : line.startsWith("-") && !line.startsWith("---")
                                    ? "#EF4444"
                                    : line.startsWith("@@")
                                      ? "#60A5FA"
                                      : "var(--text-secondary)",
                              backgroundColor:
                                line.startsWith("+") && !line.startsWith("+++")
                                  ? "rgba(34, 197, 94, 0.08)"
                                  : line.startsWith("-") && !line.startsWith("---")
                                    ? "rgba(239, 68, 68, 0.08)"
                                    : undefined,
                            }}
                          >
                            {line || " "}
                          </div>
                        ))
                      ) : (
                        <div className="text-[var(--text-muted)] p-1">No textual diff for this file.</div>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}
      </div>

      {/* Full-Width Commit Snapshot Diff Modal */}
      {expandedDiffModal && commitDetail && fileDiff && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
          onClick={() => setExpandedDiffModal(false)}
          data-testid="git-commit-diff-modal"
        >
          <div
            className="w-full max-w-4xl max-h-[82vh] flex flex-col rounded-lg border shadow-xl overflow-hidden"
            style={{ backgroundColor: "var(--bg-surface-1)", borderColor: "var(--border-strong)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-4 py-2.5 border-b flex items-center justify-between gap-3"
              style={{ borderColor: "var(--border-hairline)", backgroundColor: "var(--bg-surface-2)" }}
            >
              <div className="min-w-0 flex items-center gap-2 text-xs">
                <span className="font-mono-code font-semibold text-[var(--accent-primary)]">
                  {commitDetail.shortHash}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-code text-[var(--text-primary)] truncate">{fileDiff.path}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--text-muted)] truncate">{commitDetail.subject}</span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedDiffModal(false)}
                className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] cursor-pointer"
                aria-label="Close Diff Modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 font-mono-code text-[12px] leading-[1.55] bg-[var(--bg-canvas)]">
              {(fileDiff.diff || fileDiff.snapshotPreview).split(/\r?\n/).map((line, idx) => (
                <div
                  key={idx}
                  className="whitespace-pre px-2"
                  style={{
                    color:
                      line.startsWith("+") && !line.startsWith("+++")
                        ? "#22C55E"
                        : line.startsWith("-") && !line.startsWith("---")
                          ? "#EF4444"
                          : line.startsWith("@@")
                            ? "#60A5FA"
                            : "var(--text-secondary)",
                    backgroundColor:
                      line.startsWith("+") && !line.startsWith("+++")
                        ? "rgba(34, 197, 94, 0.08)"
                        : line.startsWith("-") && !line.startsWith("---")
                          ? "rgba(239, 68, 68, 0.08)"
                          : undefined,
                  }}
                >
                  {line || " "}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
