import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Cloud,
  GitBranch,
  GitCommit,
  Plus,
  RefreshCw,
} from "lucide-react";
import { buildGitCommitGraph, type RawGitCommit } from "../language/gitGraph";

interface GitStatusFile {
  path: string;
  status: string;
  staged: boolean;
}

interface GitPanelProps {
  onRefreshWorkspace?: () => void;
}

export const GitPanel: React.FC<GitPanelProps> = ({ onRefreshWorkspace }) => {
  const [initialized, setInitialized] = useState(false);
  const [branch, setBranch] = useState("main");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [files, setFiles] = useState<GitStatusFile[]>([]);
  const [commits, setCommits] = useState<RawGitCommit[]>([]);
  const [commitMessage, setCommitMessage] = useState("");
  const [githubToken, setGithubToken] = useState("");
  const [syncBranch, setSyncBranch] = useState("main");
  const [selectedCommitDiff, setSelectedCommitDiff] = useState<{ hash: string; diff: string } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadGit = useCallback(async () => {
    try {
      const [stRes, histRes] = await Promise.all([
        fetch("/api/ide/git/status"),
        fetch("/api/ide/git/history"),
      ]);
      if (stRes.ok) {
        const st = await stRes.json();
        setInitialized(Boolean(st.initialized));
        if (st.branch) {
          setBranch(st.branch);
          setSyncBranch(st.branch);
        }
        if (st.remoteUrl) setRemoteUrl(st.remoteUrl);
        setFiles(Array.isArray(st.files) ? st.files : []);
      }
      if (histRes.ok) {
        const hist = await histRes.json();
        setCommits(Array.isArray(hist.commits) ? hist.commits : []);
      }
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    void loadGit();
  }, [loadGit]);

  const graph = useMemo(() => buildGitCommitGraph(commits), [commits]);

  const handleInitRepo = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/ide/git/init", { method: "POST" });
      if (r.ok) {
        setStatusNotice("Git repository initialized on branch main.");
        await loadGit();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleStageToggle = async (f: GitStatusFile) => {
    await fetch("/api/ide/git/stage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: f.path, action: f.staged ? "unstage" : "stage" }),
    });
    await loadGit();
  };

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commitMessage.trim()) return;
    setBusy(true);
    try {
      const r = await fetch("/api/ide/git/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: commitMessage.trim(), stageAll: true }),
      });
      const json = await r.json();
      if (json.ok) {
        setCommitMessage("");
        setStatusNotice("Committed workspace changes.");
        await loadGit();
      } else {
        setStatusNotice(json.error || "Commit failed");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGitHubSync = async (action: "pull" | "push") => {
    if (!remoteUrl.trim()) {
      setStatusNotice("Please enter a GitHub repository remote URL (e.g. https://github.com/user/repo.git) first.");
      return;
    }
    setBusy(true);
    setStatusNotice(null);
    try {
      const r = await fetch("/api/ide/git/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          remoteUrl: remoteUrl.trim(),
          branch: syncBranch.trim() || branch || "main",
          token: githubToken.trim(),
        }),
      });
      const res = await r.json();
      if (res.ok) {
        setStatusNotice(`GitHub ${action} succeeded (${res.branch}).`);
        await loadGit();
        if (action === "pull") onRefreshWorkspace?.();
      } else {
        setStatusNotice(res.stderr || res.error || `GitHub ${action} failed`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleViewCommitDiff = async (hash: string) => {
    const r = await fetch(`/api/ide/git/commit/${encodeURIComponent(hash)}/diff`);
    if (r.ok) {
      const j = await r.json();
      setSelectedCommitDiff({ hash, diff: j.diff || "No diff available" });
    }
  };

  return (
    <div data-testid="git-panel" className="flex h-full flex-col overflow-hidden text-xs">
      <div className="flex items-center justify-between border-b border-[#1F242D] px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-300 uppercase">
          <GitBranch size={13} className="text-[#2DD4BF]" />
          <span>Source Control</span>
        </span>
        <button
          type="button"
          onClick={() => void loadGit()}
          title="Refresh Git status"
          className="rounded p-1 text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2.5 space-y-3">
        {!initialized ? (
          <div className="space-y-2 rounded border border-[#1F242D] bg-[#0A0D12] p-2.5">
            <p className="text-[11px] text-slate-400">
              No Git repository initialized in this workspace yet.
            </p>
            <button
              type="button"
              data-testid="git-init-btn"
              onClick={() => void handleInitRepo()}
              disabled={busy}
              className="w-full rounded bg-[#2DD4BF] px-2.5 py-1.5 text-[11px] font-semibold text-[#0A0D12] hover:bg-teal-300 disabled:opacity-50"
            >
              Initialize Git Repository
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded border border-[#1F242D] bg-[#0A0D12] px-2.5 py-1.5 font-mono text-[11px]">
            <span className="text-slate-400">Branch</span>
            <span className="font-semibold text-[#2DD4BF]">{branch || "main"}</span>
          </div>
        )}

        {/* Commit Form */}
        <form onSubmit={handleCommit} className="space-y-1.5">
          <input
            type="text"
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            placeholder="Commit message..."
            data-testid="git-commit-input"
            className="w-full rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1.5 text-[11px] text-slate-200 placeholder-slate-500 focus:border-[#2DD4BF]/50 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !commitMessage.trim()}
            data-testid="git-commit-btn"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#2DD4BF]/40 hover:text-[#2DD4BF] disabled:opacity-40"
          >
            <Check size={12} />
            <span>Commit Changes</span>
          </button>
        </form>

        {/* GitHub Sync */}
        <section
          data-testid="github-sync-section"
          className="space-y-2 rounded border border-[#1F242D] bg-[#0A0D12] p-2.5"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
            <Cloud size={12} />
            <span>GitHub Sync</span>
          </div>
          <input
            type="text"
            value={remoteUrl}
            onChange={(e) => setRemoteUrl(e.target.value)}
            placeholder="https://github.com/user/repo.git"
            data-testid="github-remote-input"
            className="w-full rounded border border-[#1F242D] bg-[#101318] px-2 py-1 font-mono text-[10px] text-slate-200 placeholder-slate-500 focus:border-sky-500/40 focus:outline-none"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={syncBranch}
              onChange={(e) => setSyncBranch(e.target.value)}
              placeholder="main"
              className="rounded border border-[#1F242D] bg-[#101318] px-2 py-1 font-mono text-[10px] text-slate-200"
            />
            <input
              type="password"
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
              placeholder="GitHub PAT (optional)"
              data-testid="github-token-input"
              className="rounded border border-[#1F242D] bg-[#101318] px-2 py-1 font-mono text-[10px] text-slate-200 placeholder-slate-500"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="github-pull-btn"
              onClick={() => void handleGitHubSync("pull")}
              disabled={busy}
              className="inline-flex items-center justify-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] text-slate-200 hover:border-sky-500/40 disabled:opacity-40"
            >
              <ArrowDownToLine size={11} />
              <span>Pull</span>
            </button>
            <button
              type="button"
              data-testid="github-push-btn"
              onClick={() => void handleGitHubSync("push")}
              disabled={busy}
              className="inline-flex items-center justify-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-40"
            >
              <ArrowUpFromLine size={11} />
              <span>Push</span>
            </button>
          </div>
        </section>

        {statusNotice && (
          <div className="rounded border border-[#1F242D] bg-[#161A21] px-2 py-1.5 font-mono text-[10px] text-slate-300">
            {statusNotice}
          </div>
        )}

        {/* Working Tree Changes */}
        {files.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
              Changes ({files.length})
            </div>
            {files.slice(0, 20).map((f) => (
              <button
                key={`${f.path}-${f.staged}`}
                type="button"
                onClick={() => void handleStageToggle(f)}
                className="flex w-full items-center justify-between rounded px-1.5 py-1 text-left font-mono text-[11px] hover:bg-[#161A21]"
              >
                <span className="truncate text-slate-300">{f.path}</span>
                <span className="ml-2 inline-flex items-center gap-1 shrink-0 text-[10px] text-amber-300">
                  {f.status}
                  <Plus size={10} />
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Commit History Graph */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
            <GitCommit size={11} />
            <span>Commit Graph ({commits.length})</span>
          </div>
          {commits.length === 0 ? (
            <div className="rounded border border-[#1F242D] bg-[#0A0D12] px-2.5 py-2 font-mono text-[10px] text-slate-500">
              No commits yet.
            </div>
          ) : (
            <div className="space-y-1">
              {graph.nodes.map((node) => (
                <button
                  key={node.commit.hash}
                  type="button"
                  onClick={() => void handleViewCommitDiff(node.commit.hash)}
                  className="flex w-full items-start gap-2 rounded border border-[#1F242D]/70 bg-[#0A0D12] px-2 py-1.5 text-left hover:border-slate-600"
                >
                  <span
                    className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: node.color }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-200">{node.commit.message}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {node.commit.shortHash} · {node.commit.author}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {selectedCommitDiff && (
          <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2">
            <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#2DD4BF]">
              <span>Diff {selectedCommitDiff.hash.slice(0, 7)}</span>
              <button
                type="button"
                onClick={() => setSelectedCommitDiff(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                Close
              </button>
            </div>
            <pre className="max-h-40 overflow-auto font-mono text-[10px] whitespace-pre-wrap text-slate-300">
              {selectedCommitDiff.diff}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
