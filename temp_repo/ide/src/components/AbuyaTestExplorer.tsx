import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FlaskConical, Play, RefreshCw, XCircle } from "lucide-react";

interface DiscoveredSuite {
  path: string;
  kind: "abu-test" | "aby-file";
  cases: Array<{ name: string; line: number }>;
}

interface SuiteRunOutcome {
  ok: boolean;
  passed: number;
  failed: number;
  total: number;
  durationMs: number;
  results: Array<{
    name: string;
    status: "passed" | "failed";
    durationMs: number;
    assertions: number;
    message?: string;
    stdout?: string;
  }>;
}

interface AbuyaTestExplorerProps {
  onOpenFile?: (relPath: string) => void;
}

export const AbuyaTestExplorer: React.FC<AbuyaTestExplorerProps> = ({ onOpenFile }) => {
  const [suites, setSuites] = useState<DiscoveredSuite[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, SuiteRunOutcome>>({});
  const [runningPath, setRunningPath] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);

  const discover = useCallback(async () => {
    try {
      const r = await fetch("/api/ide/tests/discover");
      if (r.ok) {
        const j = await r.json();
        setSuites(Array.isArray(j.suites) ? j.suites : []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void discover();
  }, [discover]);

  const runSuite = async (suitePath: string) => {
    setRunningPath(suitePath);
    try {
      const r = await fetch("/api/ide/tests/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: suitePath }),
      });
      if (r.ok) {
        const j = (await r.json()) as SuiteRunOutcome;
        setOutcomes((prev) => ({ ...prev, [suitePath]: j }));
      }
    } finally {
      setRunningPath(null);
    }
  };

  const handleRunAll = async () => {
    setRunningAll(true);
    try {
      for (const s of suites) {
        await runSuite(s.path);
      }
    } finally {
      setRunningAll(false);
    }
  };

  return (
    <div data-testid="test-explorer-panel" className="flex h-full flex-col overflow-hidden text-xs">
      <div className="flex items-center justify-between border-b border-[#1F242D] px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-300 uppercase">
          <FlaskConical size={13} className="text-[#2DD4BF]" />
          <span>Test Explorer</span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="test-run-all"
            onClick={() => void handleRunAll()}
            disabled={runningAll || suites.length === 0}
            className="inline-flex items-center gap-1 rounded border border-teal-500/40 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-[#2DD4BF] hover:bg-teal-500/25 disabled:opacity-40"
          >
            <Play size={10} />
            <span>{runningAll ? "Running" : "Run All"}</span>
          </button>
          <button
            type="button"
            onClick={() => void discover()}
            title="Refresh tests"
            className="rounded p-1 text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2 space-y-2">
        {suites.length === 0 ? (
          <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-3 font-mono text-[11px] text-slate-500">
            No `.test.abu` or `.aby` test suites found.
          </div>
        ) : (
          suites.map((suite) => {
            const out = outcomes[suite.path];
            const isRunning = runningPath === suite.path;
            return (
              <div
                key={suite.path}
                className="overflow-hidden rounded border border-[#1F242D] bg-[#0A0D12]"
              >
                <div className="flex items-center justify-between gap-2 bg-[#161A21]/60 px-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenFile?.(suite.path)}
                    className="truncate text-left font-mono text-[11px] font-medium text-slate-200 hover:text-[#2DD4BF]"
                    title={suite.path}
                  >
                    {suite.path}
                  </button>
                  <button
                    type="button"
                    data-testid={`run-test-${suite.path}`}
                    onClick={() => void runSuite(suite.path)}
                    disabled={isRunning}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#1F242D] bg-[#101318] px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:border-[#2DD4BF]/50 hover:text-[#2DD4BF] disabled:opacity-40"
                  >
                    <Play size={9} />
                    <span>{isRunning ? "..." : "Run"}</span>
                  </button>
                </div>

                {out ? (
                  <div className="space-y-1 p-2 font-mono text-[10px]">
                    <div className="flex items-center justify-between text-slate-400">
                      <span>
                        <strong className="text-emerald-300">{out.passed} passed</strong> ·{" "}
                        <strong className={out.failed > 0 ? "text-rose-400" : "text-slate-400"}>
                          {out.failed} failed
                        </strong>
                      </span>
                      <span className="tabular-nums">{out.durationMs} ms</span>
                    </div>
                    {out.results.map((r) => (
                      <div
                        key={r.name}
                        className="flex items-start justify-between gap-2 rounded bg-[#101318] px-2 py-1"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {r.status === "passed" ? (
                            <CheckCircle2 size={11} className="shrink-0 text-emerald-400" />
                          ) : (
                            <XCircle size={11} className="shrink-0 text-rose-400" />
                          )}
                          <span className="truncate text-slate-200">{r.name}</span>
                        </div>
                        <span className="shrink-0 tabular-nums text-slate-500">
                          {r.assertions} assert
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="px-2.5 py-1.5 font-mono text-[10px] text-slate-500">
                    {suite.cases.length} case(s): {suite.cases.map((c) => c.name).slice(0, 3).join(", ")}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
