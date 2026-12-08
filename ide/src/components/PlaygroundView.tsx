import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Sparkles,
  RotateCcw,
  Save,
  Cpu,
  CheckCircle2,
  AlertCircle,
  Zap,
  FlaskConical,
  X,
} from "lucide-react";
import { AbuyaEditor } from "./AbuyaEditor";
import type { ParsedDiagnostic } from "../language/errorParser";
import type { FunctionLensMetric, InspectResult, ThemeId } from "../types";

export interface PlaygroundPreset {
  id: string;
  label: string;
  dialect: "aby" | "abu";
  description: string;
  code: string;
}

export const PLAYGROUND_PRESETS: PlaygroundPreset[] = [
  {
    id: "hello-aby",
    label: "Pure Dholuo Core",
    dialect: "aby",
    description: "Types, pipelines (|>), effects !{io}, and algebraic matching",
    code: `// Abuya Playground — Pure Dholuo Systems Core (.aby)
kido Result<T, E> = Yie(T) | Ketho(E);

tich double_pure(n: I64) -> I64 !{pure} {
    dwoko n * 2;
}

tich compute(seed: I64) -> I64 !{io} {
    chwech ^res: Result<I64, String> = Yie(seed);
    chwech out: I64 = nyiso res {
        Yie(v) => v |> double_pure(),
        Ketho(err) => 0
    };
    nyis "Abuya result:", out;
    dwoko out;
}

chwech score: I64 = compute(21);
nyis "Final:", score;
`,
  },
  {
    id: "streams-aby",
    label: "Coroutine Streams",
    dialect: "aby",
    description: "Zero-allocation generator coroutine using miyo + chiw_achiel",
    code: `// Coroutine Stream Generator (.aby)
miyo fibonacci_stream() -> Stream<I64> !{pure} {
    chiw_achiel 1;
    chiw_achiel 1;
    chiw_achiel 2;
    chiw_achiel 3;
    chiw_achiel 5;
    chiw_achiel 8;
}

tich run_stream() -> I64 !{io} {
    chwech ^seq = fibonacci_stream();
    chwech total: I64 = len(seq);
    nyis "Stream items emitted:", total;
    dwoko total;
}

run_stream();
`,
  },
  {
    id: "ownership-aby",
    label: "Ownership & Borrow",
    dialect: "aby",
    description: "Owned (^), shared borrow (&), and mutable borrow (&!) checks",
    code: `// Deterministic Ownership & Zero-GC Borrow (.aby)
tich accumulate(&!total: I64, delta: I64) -> I64 !{mut} {
    chwech acc: I64 = total;
    acc += delta;
    dwoko acc;
}

tich summarize(&label: String, base: I64) -> I64 !{mut, io} {
    chwech updated: I64 = accumulate(base, 14);
    nyis label, updated;
    dwoko updated;
}

chwech ^banner: String = "Lolwe Runtime";
chwech final_val: I64 = summarize(&banner, 28);
nyis "Verified:", final_val;
`,
  },
  {
    id: "logic-aby",
    label: "Conditionals & Recursion",
    dialect: "aby",
    description: "Dholuo branching (ka / to), comparisons (moloyo), and recursion",
    code: `// Recursive Fibonacci in Pure Dholuo (.aby)
tich fib(n: I64) -> I64 !{pure} {
    ka n <= 1 {
        dwoko n;
    } to {
        dwoko fib(n - 1) + fib(n - 2);
    }
}

tich main() -> I64 !{io} {
    chwech val: I64 = fib(9);
    nyis "fib(9) =", val;
    dwoko val;
}

main();
`,
  },
  {
    id: "scripting-abu",
    label: "Dholuo Script (.abu)",
    dialect: "abu",
    description: "Indentation-based Abuya scripting dialect with repeat & while",
    code: `# Abuya Scripting Dialect (.abu)
ket higa = 20
ka higa moloyo 18:
    nyis "Jaduong' (Adult):", higa
to:
    nyis "Nyathi (Minor):", higa

tich fact(n):
    ka n <= 1:
        dok 1
    dok n * fact(n - 1)

kendo 3 sa:
    nyis "Ber ahinya!"

nyis "7! =", fact(7)
`,
  },
];

interface PlaygroundViewProps {
  themeId: ThemeId;
  minimapEnabled: boolean;
  capabilities: string[];
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onInspectSync: (res: InspectResult | null, path: string, loading: boolean) => void;
  onSaveAsFile: (suggestedName: string, content: string) => Promise<void>;
  onClosePlayground: () => void;
}

export const PlaygroundView: React.FC<PlaygroundViewProps> = ({
  themeId,
  minimapEnabled,
  capabilities,
  inspectorOpen,
  onToggleInspector,
  onInspectSync,
  onSaveAsFile,
  onClosePlayground,
}) => {
  const [presetId, setPresetId] = useState<string>(PLAYGROUND_PRESETS[0].id);
  const [dialect, setDialect] = useState<"aby" | "abu">("aby");
  const [code, setCode] = useState<string>(PLAYGROUND_PRESETS[0].code);
  const [autoRun, setAutoRun] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<InspectResult | null>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [jumpTo, setJumpTo] = useState<{ line: number; col: number; seq: number } | null>(null);
  const [runHistoryCount, setRunHistoryCount] = useState(0);
  const seqRef = useRef(1);

  const virtualPath = dialect === "aby" ? "playground.aby" : "playground.abu";

  const executePlayground = useCallback(
    async (source: string, pathLabel: string) => {
      setRunning(true);
      onInspectSync(result, pathLabel, true);
      try {
        const res = await fetch("/api/ide/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: source,
            filePath: pathLabel,
            target: "all",
            capabilities,
            execute: true,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as InspectResult;
          setResult(data);
          setRunHistoryCount((c) => c + 1);
          onInspectSync(data, pathLabel, false);
        } else {
          onInspectSync(null, pathLabel, false);
        }
      } catch {
        onInspectSync(null, pathLabel, false);
      } finally {
        setRunning(false);
      }
    },
    [capabilities, onInspectSync],
  );

  // Initial + debounced Auto-Run
  useEffect(() => {
    if (!autoRun) return;
    const timer = setTimeout(() => {
      void executePlayground(code, virtualPath);
    }, 300);
    return () => clearTimeout(timer);
  }, [code, virtualPath, autoRun, executePlayground]);

  const handleSelectPreset = (preset: PlaygroundPreset) => {
    setPresetId(preset.id);
    setDialect(preset.dialect);
    setCode(preset.code);
  };

  const handleDialectSwitch = (nextDialect: "aby" | "abu") => {
    if (nextDialect === dialect) return;
    setDialect(nextDialect);
    const matchingPreset = PLAYGROUND_PRESETS.find((p) => p.dialect === nextDialect);
    if (matchingPreset) {
      setPresetId(matchingPreset.id);
      setCode(matchingPreset.code);
    }
  };

  const handleFormat = async () => {
    const res = await fetch("/api/ide/format", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, filePath: virtualPath }),
    });
    if (res.ok) {
      const data = (await res.json()) as { formatted: string };
      setCode(data.formatted);
    }
  };

  const handleResetPreset = () => {
    const found = PLAYGROUND_PRESETS.find((p) => p.id === presetId) ?? PLAYGROUND_PRESETS[0];
    setDialect(found.dialect);
    setCode(found.code);
  };

  const diagnostics = useMemo<ParsedDiagnostic[]>(() => {
    if (!result?.diagnostics) return [];
    return result.diagnostics.map((d, idx) => ({
      id: `pg:${idx}:${d.line}:${d.col}`,
      file: virtualPath,
      line: d.line,
      col: d.col,
      code: d.code,
      severity: d.severity,
      message: d.message,
      hint: d.hint,
      source: "compiler",
    }));
  }, [result, virtualPath]);

  const codeLenses: FunctionLensMetric[] = result?.codeLenses ?? [];
  const exec = result?.execution;
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;

  return (
    <div
      className="flex-1 flex flex-col min-w-0 min-h-0"
      style={{ backgroundColor: "var(--bg-canvas)" }}
    >
      {/* Top Playground Toolbar */}
      <div
        className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          backgroundColor: "var(--bg-surface-1)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="flex items-center gap-1.5 text-xs font-display font-semibold text-[var(--text-primary)] whitespace-nowrap">
            <FlaskConical className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span>Abuya Playground</span>
          </span>

          <div className="h-4 w-px mx-0.5" style={{ backgroundColor: "var(--border-hairline)" }} />

          {/* Dialect Switch */}
          <div
            className="flex items-center rounded border p-0.5 text-[11px] font-mono-code"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
            }}
          >
            {(["aby", "abu"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDialectSwitch(d)}
                className="px-2 py-0.5 rounded cursor-pointer transition-colors"
                style={{
                  backgroundColor: dialect === d ? "var(--accent-subtle)" : "transparent",
                  color: dialect === d ? "var(--accent-primary)" : "var(--text-muted)",
                }}
              >
                .{d}
              </button>
            ))}
          </div>

          {/* Preset Selector */}
          <select
            aria-label="Playground Preset"
            value={presetId}
            onChange={(e) => {
              const found = PLAYGROUND_PRESETS.find((p) => p.id === e.target.value);
              if (found) handleSelectPreset(found);
            }}
            className="h-[26px] px-2 rounded border text-xs cursor-pointer focus:outline-none"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-primary)",
            }}
          >
            {PLAYGROUND_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                Preset: {p.label} (.{p.dialect})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleResetPreset}
            className="h-[26px] px-2 rounded border text-xs flex items-center gap-1 cursor-pointer hover:bg-[var(--bg-surface-3)]"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
            title="Reset Snippet to Preset"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden xl:inline">Reset</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRun((v) => !v)}
            className="h-[26px] px-2 rounded border text-xs flex items-center gap-1 cursor-pointer transition-colors"
            style={{
              backgroundColor: autoRun ? "var(--accent-subtle)" : "var(--bg-surface-2)",
              borderColor: autoRun ? "var(--accent-primary)" : "var(--border-hairline)",
              color: autoRun ? "var(--accent-primary)" : "var(--text-secondary)",
            }}
            title="Automatically compile & execute as you type"
          >
            <Zap className="w-3 h-3" />
            <span>Auto-Run</span>
          </button>

          <button
            type="button"
            onClick={() => void handleFormat()}
            className="h-[26px] px-2 rounded border text-xs flex items-center gap-1 cursor-pointer hover:bg-[var(--bg-surface-3)]"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
            title="Format Playground Snippet"
          >
            <Sparkles className="w-3 h-3" />
            <span className="hidden lg:inline">Format</span>
          </button>

          <button
            type="button"
            onClick={() => void onSaveAsFile(`examples/snippet_${Date.now().toString().slice(-4)}.${dialect}`, code)}
            className="h-[26px] px-2 rounded border text-xs flex items-center gap-1 cursor-pointer hover:bg-[var(--bg-surface-3)]"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
            title="Save Playground Snippet to Workspace"
          >
            <Save className="w-3 h-3" />
            <span className="hidden lg:inline">Save to File</span>
          </button>

          <button
            type="button"
            onClick={onToggleInspector}
            className="h-[26px] px-2 rounded border text-xs flex items-center gap-1 cursor-pointer transition-colors"
            style={{
              backgroundColor: inspectorOpen ? "var(--accent-subtle)" : "var(--bg-surface-2)",
              borderColor: inspectorOpen ? "var(--accent-primary)" : "var(--border-hairline)",
              color: inspectorOpen ? "var(--accent-primary)" : "var(--text-secondary)",
            }}
            title="Inspect Tokens, AST, MIR, WASM & LLVM IR"
          >
            <Cpu className="w-3 h-3" />
            <span className="hidden md:inline">IR</span>
          </button>

          <button
            type="button"
            onClick={() => void executePlayground(code, virtualPath)}
            disabled={running}
            className="h-[26px] px-3 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: "var(--accent-primary)",
              color: "#061110",
            }}
            title="Run Playground Code (Ctrl/Cmd + Enter)"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>{running ? "Running…" : "Run"}</span>
          </button>

          <button
            type="button"
            onClick={onClosePlayground}
            className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Return to Workspace Editor"
            aria-label="Close Playground"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split: Monaco Code Surface (Left) + Live Execution Stage (Right) */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 min-w-0">
        <div className="flex-1 min-w-0 min-h-[260px] relative">
          <AbuyaEditor
            filePath={virtualPath}
            value={code}
            language="abuya"
            themeId={themeId}
            minimapEnabled={minimapEnabled}
            diagnostics={diagnostics}
            gitDiff={{ added: [], modified: [], deleted: [] }}
            codeLenses={codeLenses}
            highlightSpan={null}
            jumpTo={jumpTo}
            onChange={setCode}
            onSave={() => void executePlayground(code, virtualPath)}
            onRun={() => void executePlayground(code, virtualPath)}
            onCursorChange={(line, col) => setCursor({ line, col })}
            onFocusPane={() => {}}
            onInspectFunction={() => {
              if (!inspectorOpen) onToggleInspector();
            }}
          />
        </div>

        {/* Live Output & Telemetry Side Pane */}
        <div
          className="w-full lg:w-[370px] xl:w-[410px] shrink-0 border-t lg:border-t-0 lg:border-l flex flex-col min-h-0 max-h-[45vh] lg:max-h-none"
          style={{
            backgroundColor: "var(--bg-surface-1)",
            borderColor: "var(--border-hairline)",
          }}
        >
          {/* Output Header & Metrics */}
          <div
            className="px-3 py-2 border-b flex items-center justify-between shrink-0"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {errorCount > 0 || (exec && !exec.ok) ? (
                <AlertCircle className="w-3.5 h-3.5 text-[var(--status-error)] shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-ok)] shrink-0" />
              )}
              <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)]">
                LIVE VM OUTPUT
              </span>
            </div>
            <div className="flex items-center gap-2 text-[10.5px] font-mono-code text-[var(--text-muted)]">
              {result && <span>{result.elapsedMs}ms</span>}
              {exec && <span>· {exec.abycBytes}B</span>}
              {exec && <span>· {exec.steps} ops</span>}
              {runHistoryCount > 0 && <span>· #{runHistoryCount}</span>}
            </div>
          </div>

          <div className="flex-1 overflow-auto p-3 space-y-3 min-h-0 font-mono-code text-[12px]">
            {/* Stdout lines */}
            {exec && exec.stdout.length > 0 && (
              <div
                className="rounded border p-2.5 space-y-1"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Stdout
                </div>
                {exec.stdout.map((line, i) => (
                  <div key={i} className="text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                    <span className="text-[var(--accent-primary)] mr-2 select-none">&gt;</span>
                    {line}
                  </div>
                ))}
              </div>
            )}

            {/* Return value summary */}
            {exec && exec.ok && (
              <div
                className="rounded border px-2.5 py-2 flex items-center justify-between text-[11.5px]"
                style={{
                  backgroundColor: "var(--bg-surface-2)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                <span className="text-[var(--text-secondary)]">Return Value</span>
                <span className="text-[var(--status-ok)] font-semibold">{exec.returnValue}</span>
              </div>
            )}

            {/* Empty / No output yet */}
            {exec && exec.ok && exec.stdout.length === 0 && (
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Program compiled and exited cleanly with no stdout output. Use <code>nyis ...;</code> to print values.
              </div>
            )}

            {/* Runtime error */}
            {exec?.error && (
              <div
                className="rounded border p-2.5 text-[11.5px]"
                style={{
                  backgroundColor: "rgba(239, 68, 68, 0.08)",
                  borderColor: "rgba(239, 68, 68, 0.35)",
                  color: "var(--status-error)",
                }}
              >
                <div className="text-[10px] uppercase tracking-wider mb-1 opacity-80">VM Error</div>
                <div className="whitespace-pre-wrap break-words">{exec.error}</div>
              </div>
            )}

            {/* Compiler Diagnostics (clickable) */}
            {diagnostics.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Diagnostics ({diagnostics.length})
                </div>
                {diagnostics.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      seqRef.current += 1;
                      setJumpTo({ line: d.line, col: d.col, seq: seqRef.current });
                    }}
                    className="w-full text-left rounded border p-2 cursor-pointer transition-colors hover:bg-[var(--bg-surface-2)]"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor:
                        d.severity === "error"
                          ? "rgba(239, 68, 68, 0.4)"
                          : "rgba(234, 179, 8, 0.4)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span
                        className="font-semibold"
                        style={{
                          color: d.severity === "error" ? "var(--status-error)" : "var(--status-warn)",
                        }}
                      >
                        {d.code}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        Ln {d.line}:{d.col}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[var(--text-primary)] mt-0.5 break-words">
                      {d.message}
                    </div>
                    {d.hint && (
                      <div className="text-[10.5px] text-[var(--text-muted)] mt-1 break-words">
                        Hint: {d.hint}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Footer info */}
          <div
            className="px-3 py-1.5 border-t text-[10.5px] font-mono-code text-[var(--text-muted)] flex items-center justify-between shrink-0"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            <span>{virtualPath}</span>
            <span>Ln {cursor.line}, Col {cursor.col}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
