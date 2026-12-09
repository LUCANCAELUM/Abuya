import React, { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type { TelemetrySamplePoint } from "../language/runtimeTelemetry";
import keywordMap from "../language/keyword_map.json";
import type { EditorDiagnosticItem } from "./AbuyaCodeEditor";
import { RuntimeMonitorPanel } from "./RuntimeMonitorPanel";

export type ConsoleTab = "output" | "problems" | "terminal" | "performance";

interface BottomConsoleProps {
  activeTab: ConsoleTab;
  onTabChange: (tab: ConsoleTab) => void;
  output: string;
  diagnostics: EditorDiagnosticItem[];
  telemetrySamples: TelemetrySamplePoint[];
  running?: boolean;
  onJumpToLine?: (line: number, col?: number) => void;
  onApplyAutoFix?: (diag: EditorDiagnosticItem, replacement: string) => void;
  onFixAllEnglish?: () => void;
  onClearOutput?: () => void;
  onClose?: () => void;
}

export const BottomConsole: React.FC<BottomConsoleProps> = ({
  activeTab,
  onTabChange,
  output,
  diagnostics,
  telemetrySamples,
  running = false,
  onJumpToLine,
  onApplyAutoFix,
  onFixAllEnglish,
  onClearOutput,
  onClose,
}) => {
  const termHostRef = useRef<HTMLDivElement | null>(null);
  const termInstanceRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [termConnected, setTermConnected] = useState(false);
  const [maximized, setMaximized] = useState(false);

  const kwFixes = (keywordMap.diagnostics?.keywords ?? {}) as Record<string, string>;

  const findFixForDiag = (d: EditorDiagnosticItem): string | null => {
    if (d.code !== "E_PURE_DHOLUO") return null;
    const match = /'([a-zA-Z_]+)'/.exec(d.message);
    if (match && kwFixes[match[1]]) return kwFixes[match[1]];
    return null;
  };

  useEffect(() => {
    if (activeTab !== "terminal") return;
    const host = termHostRef.current;
    if (!host || termInstanceRef.current) return;

    const term = new XTerm({
      theme: {
        background: "#0A0D12",
        foreground: "#E2E8F0",
        cursor: "#2DD4BF",
      },
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      fontSize: 12,
      cursorBlink: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    fit.fit();
    termInstanceRef.current = term;
    fitRef.current = fit;

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ide/pty`);
    wsRef.current = ws;

    ws.onopen = () => {
      setTermConnected(true);
    };
    ws.onmessage = (ev) => {
      term.write(String(ev.data));
    };
    ws.onclose = () => {
      setTermConnected(false);
    };

    const dataSub = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    });

    const onResize = () => fit.fit();
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      dataSub.dispose();
      ws.close();
      term.dispose();
      termInstanceRef.current = null;
      fitRef.current = null;
      wsRef.current = null;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === "terminal") {
      setTimeout(() => fitRef.current?.fit(), 50);
    }
  }, [activeTab]);

  return (
    <div
      data-testid="vscode-bottom-panel"
      className={`flex shrink-0 flex-col border-t border-[#1F242D] bg-[#101318] transition-all ${
        maximized ? "h-80" : "h-44"
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#1F242D] px-3 py-1">
        <div className="flex items-center gap-1 font-mono text-[11px]">
          <button
            type="button"
            data-testid="console-tab-output"
            onClick={() => onTabChange("output")}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 transition ${
              activeTab === "output"
                ? "bg-[#161A21] font-semibold text-[#2DD4BF]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Terminal size={12} />
            <span>Build Output</span>
          </button>

          <button
            type="button"
            data-testid="console-tab-problems"
            onClick={() => onTabChange("problems")}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 transition ${
              activeTab === "problems"
                ? "bg-[#161A21] font-semibold text-amber-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {diagnostics.length > 0 ? (
              <AlertTriangle size={12} className="text-amber-400" />
            ) : (
              <CheckCircle2 size={12} className="text-emerald-400" />
            )}
            <span>Problems ({diagnostics.length})</span>
          </button>

          <button
            type="button"
            data-testid="console-tab-terminal"
            onClick={() => onTabChange("terminal")}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 transition ${
              activeTab === "terminal"
                ? "bg-[#161A21] font-semibold text-sky-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Terminal size={12} />
            <span>Terminal</span>
          </button>

          <button
            type="button"
            data-testid="console-tab-performance"
            onClick={() => onTabChange("performance")}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 transition ${
              activeTab === "performance"
                ? "bg-[#161A21] font-semibold text-[#2DD4BF]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Activity size={12} />
            <span>Performance ({telemetrySamples.length})</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {activeTab === "problems" && diagnostics.some((d) => findFixForDiag(d) !== null) && onFixAllEnglish && (
            <button
              type="button"
              onClick={onFixAllEnglish}
              className="inline-flex items-center gap-1 rounded border border-teal-500/40 bg-teal-500/10 px-2 py-0.5 font-mono text-[10px] text-[#2DD4BF] hover:bg-teal-500/20"
            >
              <Wrench size={10} />
              <span>Auto-Fix All Dholuo</span>
            </button>
          )}

          {activeTab === "output" && onClearOutput && (
            <button
              type="button"
              onClick={onClearOutput}
              title="Clear Build Output"
              className="rounded p-1 text-slate-500 hover:bg-[#161A21] hover:text-slate-200"
            >
              <Trash2 size={11} />
            </button>
          )}

          {activeTab === "terminal" && (
            <span className="font-mono text-[10px] text-slate-500">
              {termConnected ? "PTY Connected" : "Disconnected"}
            </span>
          )}

          <button
            type="button"
            data-testid="console-toggle-maximize"
            onClick={() => setMaximized((v) => !v)}
            title={maximized ? "Restore Panel Size" : "Maximize Panel Size"}
            className="rounded p-1 text-slate-500 hover:bg-[#161A21] hover:text-slate-200"
          >
            {maximized ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
          </button>

          {onClose && (
            <button
              type="button"
              data-testid="console-close"
              onClick={onClose}
              title="Hide Bottom Panel (Ctrl+J)"
              className="rounded p-1 text-slate-500 hover:bg-[#161A21] hover:text-slate-200"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden bg-[#0A0D12]">
        {activeTab === "output" && (
          <pre
            data-testid="console-build-output"
            className="h-full overflow-auto p-3 font-mono text-xs whitespace-pre-wrap text-slate-300"
          >
            {output}
          </pre>
        )}

        {activeTab === "problems" && (
          <div className="h-full overflow-auto p-2 space-y-1">
            {diagnostics.length === 0 ? (
              <div className="flex h-full items-center justify-center font-mono text-xs text-slate-500">
                Onge ketho — Zero compiler or semantic problems.
              </div>
            ) : (
              diagnostics.map((d, idx) => {
                const fix = findFixForDiag(d);
                return (
                  <div
                    key={`${d.code || "D"}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded border border-[#1F242D] bg-[#101318] px-2.5 py-1.5 font-mono text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToLine?.(d.span?.line || 1, d.span?.col || 1)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[#2DD4BF]"
                    >
                      <span className={d.level === "warning" ? "text-amber-300" : "text-rose-400"}>
                        [{d.code || "ABY"}]
                      </span>
                      <span className="truncate text-slate-200">{d.message}</span>
                      <span className="shrink-0 text-[10px] text-slate-500">
                        Ln {d.span?.line || 1}:{d.span?.col || 1}
                      </span>
                    </button>
                    {fix && onApplyAutoFix && (
                      <button
                        type="button"
                        onClick={() => onApplyAutoFix(d, fix)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-teal-500/40 bg-teal-500/10 px-2 py-0.5 text-[10px] text-[#2DD4BF] hover:bg-teal-500/20"
                      >
                        <Wrench size={10} />
                        <span>Use '{fix}'</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === "terminal" && <div ref={termHostRef} className="h-full w-full p-1" />}

        {activeTab === "performance" && (
          <RuntimeMonitorPanel samples={telemetrySamples} running={running} />
        )}
      </div>
    </div>
  );
};
