import React, { useEffect, useRef, useState } from "react";
import { Terminal as TerminalIcon, AlertCircle, Hammer, Trash2, RotateCw, X, Wrench, Activity } from "lucide-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { computeDiagnosticFix } from "../language/autoFix";
import type { ParsedDiagnostic } from "../language/errorParser";
import type { RuntimeRunSummary, RuntimeTelemetrySample } from "../language/runtimeTelemetry";
import { RuntimeMonitorPanel } from "./RuntimeMonitorPanel";

export type BottomTab = "terminal" | "output" | "problems" | "performance";

interface BottomConsoleProps {
  activeTab: BottomTab;
  onTabChange: (t: BottomTab) => void;
  onClose: () => void;
  buildLogs: Array<{ id: string; text: string; kind: "stdout" | "stderr" | "cmd" | "info" }>;
  onClearOutput: () => void;
  diagnostics: ParsedDiagnostic[];
  activeCode?: string;
  onJumpToDiagnostic: (d: ParsedDiagnostic) => void;
  onAutoFix?: () => void;
  onAutoFixDiagnostic?: (d: ParsedDiagnostic) => void;
  telemetrySamples?: RuntimeTelemetrySample[];
  telemetryRuns?: RuntimeRunSummary[];
  isRunningRing?: boolean;
  onRunRing?: () => void;
  onClearTelemetry?: () => void;
}

export const BottomConsole: React.FC<BottomConsoleProps> = ({
  activeTab,
  onTabChange,
  onClose,
  buildLogs,
  onClearOutput,
  diagnostics,
  activeCode,
  onJumpToDiagnostic,
  onAutoFix,
  onAutoFixDiagnostic,
  telemetrySamples = [],
  telemetryRuns = [],
  isRunningRing = false,
  onRunRing,
  onClearTelemetry,
}) => {
  const termContainerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [ptyConnected, setPtyConnected] = useState(false);

  const connectPty = () => {
    const term = termRef.current;
    if (!term) return;
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ide/pty`);
    wsRef.current = ws;

    ws.onopen = () => {
      setPtyConnected(true);
      fitRef.current?.fit();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as { type: string; data?: string };
        if (msg.type === "output" && msg.data) {
          term.write(msg.data);
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      setPtyConnected(false);
    };
  };

  useEffect(() => {
    const el = termContainerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: 12.5,
      lineHeight: 1.35,
      theme: {
        background: "#101318",
        foreground: "#E6EAF0",
        cursor: "#14B8A6",
        selectionBackground: "#14B8A633",
        black: "#161A21",
        red: "#EF4444",
        green: "#22C55E",
        yellow: "#EAB308",
        blue: "#60A5FA",
        magenta: "#C084FC",
        cyan: "#14B8A6",
        white: "#E6EAF0",
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(el);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;

    term.onData((data) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "input", data }));
      }
    });

    connectPty();

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {
        // ignore resize errors when hidden
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      wsRef.current?.close();
      term.dispose();
    };
  }, []);

  useEffect(() => {
    if (activeTab === "terminal") {
      setTimeout(() => fitRef.current?.fit(), 30);
    }
  }, [activeTab]);

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warnCount = diagnostics.filter((d) => d.severity === "warning").length;
  const fixableCount =
    activeCode !== undefined
      ? diagnostics.filter((d) => computeDiagnosticFix(activeCode, d) !== null).length
      : diagnostics.length;

  const parseClickableLine = (text: string): ParsedDiagnostic | null => {
    const m = /^(.+?):(\d+):(\d+)\s+\[([A-Z0-9_]+)\]\s+(.+)$/.exec(text.trim());
    if (m) {
      return {
        id: `out:${m[1]}:${m[2]}:${m[3]}`,
        file: m[1],
        line: Number(m[2]),
        col: Number(m[3]),
        code: m[4],
        severity: "error",
        message: m[5],
        source: "cli",
      };
    }
    const abu = /^\s*-->\s+(.+?):(\d+):(\d+)\s*$/.exec(text);
    if (abu) {
      return {
        id: `out-abu:${abu[1]}:${abu[2]}:${abu[3]}`,
        file: abu[1],
        line: Number(abu[2]),
        col: Number(abu[3]),
        code: "AbuyaError",
        severity: "error",
        message: text.trim(),
        source: "cli",
      };
    }
    return null;
  };

  return (
    <section
      className="h-[220px] shrink-0 flex flex-col border-t"
      style={{
        backgroundColor: "var(--bg-surface-1)",
        borderColor: "var(--border-hairline)",
      }}
    >
      {/* Header Tabs */}
      <div
        className="h-[32px] px-3 flex items-center justify-between border-b shrink-0 select-none"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTabChange("terminal")}
            className="h-[24px] px-2.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            style={{
              backgroundColor: activeTab === "terminal" ? "var(--bg-surface-3)" : "transparent",
              color: activeTab === "terminal" ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <TerminalIcon className="w-3.5 h-3.5" />
            <span>Terminal</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange("output")}
            className="h-[24px] px-2.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            style={{
              backgroundColor: activeTab === "output" ? "var(--bg-surface-3)" : "transparent",
              color: activeTab === "output" ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <Hammer className="w-3.5 h-3.5" />
            <span>Build Output</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange("problems")}
            className="h-[24px] px-2.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            style={{
              backgroundColor: activeTab === "problems" ? "var(--bg-surface-3)" : "transparent",
              color: activeTab === "problems" ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Problems</span>
            {(errorCount > 0 || warnCount > 0) && (
              <span className="font-mono-code text-[11px] text-[var(--status-error)]">
                {errorCount}/{warnCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onTabChange("performance")}
            data-testid="bottom-tab-performance"
            className="h-[24px] px-2.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            style={{
              backgroundColor: activeTab === "performance" ? "var(--bg-surface-3)" : "transparent",
              color: activeTab === "performance" ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <Activity className="w-3.5 h-3.5" style={{ color: isRunningRing ? "var(--accent-primary)" : undefined }} />
            <span>Performance</span>
            {telemetrySamples.length > 0 && (
              <span className="font-mono-code tabular-nums text-[10.5px] text-[var(--text-muted)]">
                {telemetrySamples[telemetrySamples.length - 1].memoryMb.toFixed(0)}MB · {telemetrySamples[telemetrySamples.length - 1].cpuTimeMs.toFixed(0)}ms
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {activeTab === "terminal" && (
            <button
              type="button"
              onClick={connectPty}
              className="px-2 py-0.5 rounded text-[11px] flex items-center gap-1 hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] cursor-pointer"
              title={ptyConnected ? "Restart PTY Session" : "Reconnect PTY"}
            >
              <RotateCw className="w-3 h-3" />
              <span>{ptyConnected ? "bash" : "Reconnect"}</span>
            </button>
          )}
          {activeTab === "output" && (
            <button
              type="button"
              onClick={onClearOutput}
              className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Clear Build Output"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Hide Console"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        <div
          ref={termContainerRef}
          className="w-full h-full px-2 py-1"
          style={{ display: activeTab === "terminal" ? "block" : "none" }}
        />

        {activeTab === "output" && (
          <div className="h-full overflow-y-auto p-3 font-mono-code text-[12px] leading-[1.55] space-y-1">
            {buildLogs.length === 0 ? (
              <div className="text-[var(--text-muted)]">
                Run or Build an Abuya file to stream compiler output and clickable diagnostics.
              </div>
            ) : (
              buildLogs.map((entry) =>
                entry.text.split(/\r?\n/).map((line, i) => {
                  const diag = entry.kind === "stderr" ? parseClickableLine(line) : null;
                  if (diag) {
                    return (
                      <button
                        key={`${entry.id}-${i}`}
                        type="button"
                        onClick={() => onJumpToDiagnostic(diag)}
                        className="block text-left w-full underline decoration-dotted hover:bg-[var(--bg-surface-2)] px-1 rounded cursor-pointer text-[var(--status-error)]"
                      >
                        {line}
                      </button>
                    );
                  }
                  return (
                    <div
                      key={`${entry.id}-${i}`}
                      className="px-1 whitespace-pre-wrap break-words"
                      style={{
                        color:
                          entry.kind === "stderr"
                            ? "var(--status-error)"
                            : entry.kind === "cmd"
                              ? "var(--accent-primary)"
                              : entry.kind === "info"
                                ? "var(--text-secondary)"
                                : "var(--text-primary)",
                      }}
                    >
                      {line}
                    </div>
                  );
                }),
              )
            )}
          </div>
        )}

        {activeTab === "problems" && (
          <div className="h-full overflow-y-auto flex flex-col">
            {diagnostics.length > 0 && onAutoFix && (
              <div
                className="px-3 py-1.5 border-b flex items-center justify-between bg-[var(--bg-surface-2)] shrink-0"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {diagnostics.length} issue(s) detected ({fixableCount} auto-fixable). Apply compiler quick fixes.
                </span>
                <button
                  type="button"
                  data-testid="problems-autofix-all"
                  onClick={onAutoFix}
                  disabled={fixableCount === 0}
                  className="px-2.5 py-1 rounded text-xs font-medium text-white shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1"
                  style={{ backgroundColor: "var(--accent-primary)" }}
                >
                  <Wrench className="w-3 h-3" />
                  <span>Auto-Fix All ({fixableCount})</span>
                </button>
              </div>
            )}
            {diagnostics.length === 0 ? (
              <div className="p-4 text-xs text-[var(--text-muted)]">No problems detected in active workspace buffers.</div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr
                    className="border-b text-[11px] text-[var(--text-muted)]"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <th className="py-1.5 px-3 font-medium">Kido</th>
                    <th className="py-1.5 px-3 font-medium">Ketho / Wach</th>
                    <th className="py-1.5 px-3 font-medium">Fayil</th>
                    <th className="py-1.5 px-3 font-medium text-right">Ranyisi</th>
                    <th className="py-1.5 px-3 font-medium text-right">Reng'o</th>
                  </tr>
                </thead>
                <tbody>
                  {diagnostics.map((d) => {
                    const fix = activeCode !== undefined ? computeDiagnosticFix(activeCode, d) : null;
                    return (
                      <tr
                        key={d.id}
                        onClick={() => onJumpToDiagnostic(d)}
                        className="border-b hover:bg-[var(--bg-surface-2)] cursor-pointer"
                        style={{ borderColor: "var(--border-hairline)" }}
                      >
                        <td
                          className="py-1.5 px-3 font-mono-code font-medium whitespace-nowrap"
                          style={{ color: d.severity === "error" ? "var(--status-error)" : "var(--status-warn)" }}
                        >
                          {d.dholuoTitle ? `${d.dholuoTitle}` : d.code}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--text-primary)]">
                          <div>{d.dholuoMessage || d.message}</div>
                          {(d.dholuoHint || d.hint) && (
                            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                              Paro: {d.dholuoHint || d.hint}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-3 font-mono-code text-[var(--text-secondary)] whitespace-nowrap">
                          {d.file}
                        </td>
                        <td className="py-1.5 px-3 font-mono-code text-[var(--text-muted)] text-right whitespace-nowrap">
                          {d.line}:{d.col}
                        </td>
                        <td className="py-1.5 px-3 text-right whitespace-nowrap">
                          {fix && onAutoFixDiagnostic ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAutoFixDiagnostic(d);
                              }}
                              title={`${fix.title} (${fix.dholuoTitle})`}
                              className="px-2 py-0.5 rounded text-[11px] font-medium border hover:bg-[var(--accent-subtle)] cursor-pointer inline-flex items-center gap-1"
                              style={{
                                borderColor: "var(--accent-primary)",
                                color: "var(--accent-primary)",
                              }}
                            >
                              <Wrench className="w-2.5 h-2.5" />
                              <span>Fix</span>
                            </button>
                          ) : (
                            <span className="text-[10.5px] text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === "performance" && (
          <RuntimeMonitorPanel
            samples={telemetrySamples}
            runs={telemetryRuns}
            isRunningRing={isRunningRing}
            onRunRing={onRunRing}
            onClear={onClearTelemetry}
          />
        )}
      </div>
    </section>
  );
};
