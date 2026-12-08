import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Sparkles,
  RotateCcw,
  Save,
  Cpu,
  CheckCircle2,
  AlertCircle,
  FlaskConical,
  X,
  Smartphone,
  Terminal,
  Activity,
  Globe,
  Database,
  Brain,
  Wifi,
  Battery,
  MapPin,
  Bell,
  Sliders,
} from "lucide-react";
import { AbuyaEditor } from "./AbuyaEditor";
import {
  getDholuoCodeTitle,
  getDholuoSeverity,
  translateDiagnosticHint,
  translateDiagnosticMessage,
  type ParsedDiagnostic,
} from "../language/errorParser";
import type {
  AppPreviewState,
  MobileWidget,
  MobileEvent,
  HttpRoutePreview,
  AiOutputPreview,
  FunctionLensMetric,
  InspectResult,
  ThemeId,
} from "../types";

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
    description: "Types (Namba64, Wach), pipelines (|>), effects !{nyis, ler}, and algebraic Duoko matching",
    code: `// Abuya Playground — Pure Dholuo Core & Duoko (.aby)
tich duong_lilo(n: Namba64) -> Namba64 !{ler} {
    dwoko n * 2;
}

tich kwan_mwandu(seed: Namba64) -> Namba64 !{nyis, ler} {
    chwech ^res: Duoko = Yie(seed);
    chwech out: Namba64 = nyiso res {
        Yie(v) => v |> duong_lilo(),
        Ketho(err) => 0,
    };
    nyis "Duoko mar Abuya:", out;
    dwoko out;
}

tich __main__() -> Namba64 !{nyis, ler} {
    chwech score: Namba64 = kwan_mwandu(21);
    nyis "Giko kwan:", score;
    dok score;
}
`,
  },
  {
    id: "mobile-app",
    label: "Mobile & Device Sensors",
    dialect: "aby",
    description: "Declarative Mobile GUI (!{neno}) & Mobile hardware sensors (!{sim})",
    code: `// Abuya Playground — Mobile App & Sensors (.aby)
tich __main__() -> Namba64 !{ler, nyis, neno, sim} {
    // 1. Declarative Mobile Screen & Widgets
    neno_skirin("Abuya Mobile Hub", "otieno");
    neno_wach("Ber, Joma Abuya! Kar romo mar simu.");
    neno_kad("System Check", "100% Pure Dholuo Native App Engine");
    neno_pimo("Teko mar Simu", 92);
    neno_baton("Gwel Joma Manyien", "or_gwelo");
    neno_input("Nyingi...", "LuoDev_2026");
    neno_bach("Active Engine", "ber");

    // 2. Mobile Hardware & Sensor Interaction
    sim_vibret(200);
    sim_nyis_ot("Giko Tich", "App ochako maber e simu!");
    ket bat: Namba64 = sim_betri();
    ket gps_loc: Wach = sim_gps();
    
    nyis "Simu betri:", bat, "% | GPS:", gps_loc;
    dok bat;
}
`,
  },
  {
    id: "web-db-ai",
    label: "Web, DB & AI Vectors",
    dialect: "aby",
    description: "HTTP services (!{mbui}), Table store (!{kanyo}), and Vector AI (!{rieko})",
    code: `// Abuya Playground — Web Server, Database & Vector AI (.aby)
tich __main__() -> Namba64 !{ler, nyis, mbui, kanyo, rieko} {
    // 1. Web HTTP Service
    mbui_yo("GET", "/api/kar_chiro", "Active Luo Commerce Node");
    mbui_duoko(200, "Online: Port 3000");

    // 2. Embedded Database Store
    kanyo_ket("jopuonj", "expert_1", "LuoTech Principal Engineer");
    ket dev: Yiero = kanyo_yud("jopuonj", "expert_1");

    // 3. AI Vector Embeddings & Similarity Compute
    ket v1 = [0.9, 0.1, 0.4];
    ket v2 = [0.8, 0.2, 0.5];
    ket sim_score: Ratong64 = rieko_machiegni(v1, v2);
    ket probs = rieko_softmax([2.0, 1.0, 0.1]);

    nyis "AI Cosine Similarity:", sim_score;
    nyis "AI Softmax Probabilities:", probs;
    dok 100;
}
`,
  },
  {
    id: "streams-aby",
    label: "Coroutine Streams",
    dialect: "aby",
    description: "Zero-allocation generator coroutine using miyo + chiw_achiel",
    code: `// Coroutine Stream Generator (.aby)
miyo fibonacci_stream() -> Aora !{ler} {
    chiw_achiel 1;
    chiw_achiel 1;
    chiw_achiel 2;
    chiw_achiel 3;
    chiw_achiel 5;
    chiw_achiel 8;
}

tich __main__() -> Namba64 !{nyis, ler} {
    chwech ^seq = fibonacci_stream();
    chwech total: Namba64 = kwan(seq);
    nyis "Gik ma aora ochiwo:", total;
    dok total;
}
`,
  },
  {
    id: "ownership-aby",
    label: "Ownership & Borrow",
    dialect: "aby",
    description: "Owned (^), shared borrow (&), and mutable borrow (&!) checks",
    code: `// Deterministic Ownership & Zero-GC Borrow (.aby)
tich med_kwan(&!total: Namba64, delta: Namba64) -> Namba64 !{lok} {
    total = total + delta;
    dwoko total;
}

tich summarize(&label: Wach, base: Namba64) -> Namba64 !{lok, nyis} {
    ket updated: Namba64 = base;
    med_kwan(&!updated, 14);
    nyis label, updated;
    dwoko updated;
}

tich __main__() -> Namba64 !{lok, nyis} {
    chwech ^banner: Wach = "Lolwe Runtime 0.2.0";
    chwech final_val: Namba64 = summarize(&banner, 28);
    nyis "Kwan mogik:", final_val;
    dok final_val;
}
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
    nyis "Ber ahinya e Abuya Studio!"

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
  const [activeStageTab, setActiveStageTab] = useState<"console" | "mobile" | "sensors" | "web_db" | "ai">("console");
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
      dholuoSeverity: getDholuoSeverity(d.severity),
      dholuoTitle: getDholuoCodeTitle(d.code),
      dholuoMessage: translateDiagnosticMessage(d.message, d.code),
      dholuoHint: translateDiagnosticHint(d.hint),
    }));
  }, [result, virtualPath]);

  const codeLenses: FunctionLensMetric[] = result?.codeLenses ?? [];
  const exec = result?.execution;
  const appPreview = (exec?.appPreview as AppPreviewState | undefined);
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;

  return (
    <div
      className="flex-1 flex flex-col min-w-0 min-h-0 select-none"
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
            className="flex items-center p-0.5 rounded border text-[11px] font-mono-code"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <button
              type="button"
              onClick={() => handleDialectSwitch("aby")}
              className="px-2 py-0.5 rounded transition-colors cursor-pointer"
              style={{
                backgroundColor: dialect === "aby" ? "var(--bg-surface-3)" : "transparent",
                color: dialect === "aby" ? "var(--accent-primary)" : "var(--text-muted)",
                fontWeight: dialect === "aby" ? 600 : 400,
              }}
              title="Systems Dialect (.aby)"
            >
              .aby
            </button>
            <button
              type="button"
              onClick={() => handleDialectSwitch("abu")}
              className="px-2 py-0.5 rounded transition-colors cursor-pointer"
              style={{
                backgroundColor: dialect === "abu" ? "var(--bg-surface-3)" : "transparent",
                color: dialect === "abu" ? "var(--accent-primary)" : "var(--text-muted)",
                fontWeight: dialect === "abu" ? 600 : 400,
              }}
              title="Scripting Dialect (.abu)"
            >
              .abu
            </button>
          </div>

          {/* Preset Selector */}
          <select
            value={presetId}
            onChange={(e) => {
              const p = PLAYGROUND_PRESETS.find((x) => x.id === e.target.value);
              if (p) handleSelectPreset(p);
            }}
            className="text-xs py-1 px-2 rounded border focus:outline-none cursor-pointer"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-primary)",
            }}
          >
            {PLAYGROUND_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.dialect === "aby" ? ".aby" : ".abu"})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleResetPreset}
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] transition-colors cursor-pointer"
            title="Reset preset to default"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleFormat()}
            className="h-[26px] px-2 rounded border text-xs flex items-center gap-1 cursor-pointer transition-colors"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
            title="Format Playground Code"
          >
            <Sparkles className="w-3 h-3 text-[var(--accent-primary)]" />
            <span className="hidden sm:inline">Format</span>
          </button>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] cursor-pointer mr-1">
            <input
              type="checkbox"
              checked={autoRun}
              onChange={(e) => setAutoRun(e.target.checked)}
              className="rounded accent-[var(--accent-primary)] cursor-pointer"
            />
            <span>Auto-Run</span>
          </label>

          <button
            type="button"
            onClick={() => void onSaveAsFile(virtualPath, code)}
            className="h-[26px] px-2 rounded border text-xs flex items-center gap-1 cursor-pointer transition-colors"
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

      {/* Main Split: Monaco Code Surface (Left) + Multi-Domain Live Execution Stage (Right) */}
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

        {/* Live Multi-Domain Simulator & Output Side Pane */}
        <div
          className="w-full lg:w-[410px] xl:w-[460px] shrink-0 border-t lg:border-t-0 lg:border-l flex flex-col min-h-0 max-h-[50vh] lg:max-h-none"
          style={{
            backgroundColor: "var(--bg-surface-1)",
            borderColor: "var(--border-hairline)",
          }}
        >
          {/* Stage Tabs Navigation */}
          <div
            className="px-2 py-1.5 border-b flex items-center justify-between gap-1 overflow-x-auto no-scrollbar shrink-0 text-xs"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <div className="flex items-center gap-1">
              {[
                { id: "console", label: "Wang Kwan", icon: <Terminal className="w-3.5 h-3.5" /> },
                { id: "mobile", label: "Skirin Simu", icon: <Smartphone className="w-3.5 h-3.5" /> },
                { id: "sensors", label: "Sensors", icon: <Activity className="w-3.5 h-3.5" /> },
                { id: "web_db", label: "Mbui & DB", icon: <Database className="w-3.5 h-3.5" /> },
                { id: "ai", label: "Rieko AI", icon: <Brain className="w-3.5 h-3.5" /> },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveStageTab(tab.id as any)}
                  className={`px-2 py-1 rounded flex items-center gap-1.5 transition-colors cursor-pointer text-[11px] ${
                    activeStageTab === tab.id
                      ? "bg-[var(--accent-primary)] text-slate-950 font-semibold"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)]"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 text-[10px] font-mono-code text-[var(--text-muted)] shrink-0">
              {result && <span>{result.elapsedMs}ms</span>}
            </div>
          </div>

          {/* Tab Views */}
          <div className="flex-1 overflow-auto p-3 space-y-3 min-h-0 font-mono-code text-[12px]">
            {/* 1. CONSOLE TAB */}
            {activeStageTab === "console" && (
              <div className="space-y-3">
                {exec && exec.stdout.length > 0 && (
                  <div
                    className="rounded border p-2.5 space-y-1"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      Stdout Output (Golo oko)
                    </div>
                    {exec.stdout.map((line, i) => (
                      <div key={`stdout-${i}`} className="text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                        <span className="text-[var(--accent-primary)] mr-2 select-none">&gt;</span>
                        {line}
                      </div>
                    ))}
                  </div>
                )}

                {exec && exec.ok && (
                  <div
                    className="rounded border px-2.5 py-2 flex items-center justify-between text-[11.5px]"
                    style={{
                      backgroundColor: "var(--bg-surface-2)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    <span className="text-[var(--text-secondary)]">Dwoko (Return Value)</span>
                    <span className="text-[var(--status-ok)] font-semibold">{exec.returnValue}</span>
                  </div>
                )}

                {exec && exec.ok && exec.stdout.length === 0 && (
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    Program compiled and executed cleanly. Use <code>nyis ...;</code> to emit values.
                  </div>
                )}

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
                            {d.dholuoTitle ? `${d.dholuoTitle} (${d.code})` : d.code}
                          </span>
                          <span className="text-[var(--text-muted)]">
                            Ln {d.line}:{d.col}
                          </span>
                        </div>
                        <div className="text-[11.5px] text-[var(--text-primary)] mt-0.5 break-words">
                          {d.dholuoMessage || d.message}
                        </div>
                        {(d.dholuoHint || d.hint) && (
                          <div className="text-[10.5px] text-[var(--text-muted)] mt-1 break-words">
                            Paro: {d.dholuoHint || d.hint}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 2. MOBILE SIMULATOR TAB */}
            {activeStageTab === "mobile" && (
              <div className="flex justify-center py-2">
                <div className="w-[260px] rounded-[28px] border-4 border-slate-800 bg-slate-950 p-3 shadow-2xl flex flex-col space-y-2 min-h-[360px] text-slate-100 font-sans">
                  {/* Phone Notch & Status Bar */}
                  <div className="flex items-center justify-between text-[10px] text-slate-400 px-1">
                    <span>9:41</span>
                    <div className="w-16 h-3 bg-slate-900 rounded-full" />
                    <div className="flex items-center gap-1">
                      <Wifi className="w-3 h-3 text-emerald-400" />
                      <Battery className="w-3 h-3 text-emerald-400" />
                    </div>
                  </div>

                  {/* App Screen Header */}
                  <div className="border-b border-slate-800 pb-2 pt-1">
                    <h4 className="text-xs font-bold text-emerald-400 flex items-center justify-between">
                      <span>{appPreview?.screens?.[0]?.title ?? "Abuya WangNeno"}</span>
                      <span className="text-[9px] uppercase px-1 rounded bg-emerald-950 text-emerald-300 font-mono">
                        {appPreview?.screens?.[0]?.theme ?? "Live"}
                      </span>
                    </h4>
                  </div>

                  {/* Rendered Widgets List */}
                  <div className="flex-1 space-y-2 overflow-y-auto py-1">
                    {appPreview?.screens?.[0]?.widgets && appPreview.screens[0].widgets.length > 0 ? (
                      appPreview.screens[0].widgets.map((widget: MobileWidget, widx: number) => {
                        const widgetKey = `widget-${widx}-${widget.kind}`;
                        if (widget.kind === "text") {
                          return (
                            <div key={widgetKey} className="text-xs text-slate-200">
                              {widget.label}
                            </div>
                          );
                        }
                        if (widget.kind === "card") {
                          return (
                            <div key={widgetKey} className="rounded bg-slate-900/90 border border-slate-800 p-2 space-y-1">
                              <div className="text-[11px] font-bold text-emerald-300">{widget.label}</div>
                              <div className="text-[10px] text-slate-400">{widget.value}</div>
                            </div>
                          );
                        }
                        if (widget.kind === "button") {
                          return (
                            <button
                              key={widgetKey}
                              type="button"
                              className="w-full py-1.5 px-2 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shadow-sm transition-colors text-center"
                            >
                              {widget.label}
                            </button>
                          );
                        }
                        if (widget.kind === "input") {
                          return (
                            <input
                              key={widgetKey}
                              type="text"
                              readOnly
                              value={widget.value}
                              placeholder={widget.label}
                              className="w-full py-1 px-2 rounded bg-slate-900 border border-slate-700 text-xs text-slate-200"
                            />
                          );
                        }
                        if (widget.kind === "metric") {
                          return (
                            <div key={widgetKey} className="rounded bg-slate-900 p-2 border border-slate-800 space-y-1">
                              <div className="flex justify-between text-[10px] text-slate-400">
                                <span>{widget.label}</span>
                                <span className="text-emerald-400 font-semibold">{widget.value}</span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                <div className="h-full bg-emerald-400 rounded-full" style={{ width: widget.value }} />
                              </div>
                            </div>
                          );
                        }
                        if (widget.kind === "badge") {
                          return (
                            <span
                              key={widgetKey}
                              className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-800"
                            >
                              {widget.label}
                            </span>
                          );
                        }
                        return null;
                      })
                    ) : (
                      <div className="text-[11px] text-slate-500 text-center py-8">
                        No UI widgets declared yet. Use <code>neno_skirin(...)</code> and <code>neno_kad(...)</code> with <code>!&#123;neno&#125;</code> to build mobile screens!
                      </div>
                    )}
                  </div>

                  {/* Phone Home Bar */}
                  <div className="pt-1 flex justify-center">
                    <div className="w-20 h-1 bg-slate-800 rounded-full" />
                  </div>
                </div>
              </div>
            )}

            {/* 3. SENSORS & HARDWARE TAB */}
            {activeStageTab === "sensors" && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-primary)] mb-1">
                  Mobile Device Sensors (!&#123;sim&#125;)
                </div>
                {appPreview?.mobileEvents && appPreview.mobileEvents.length > 0 ? (
                  appPreview.mobileEvents.map((evt: MobileEvent, idx: number) => (
                    <div
                      key={`event-${idx}-${evt.kind}`}
                      className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        {evt.kind === "battery" && <Battery className="w-4 h-4 text-emerald-400" />}
                        {evt.kind === "gps" && <MapPin className="w-4 h-4 text-sky-400" />}
                        {evt.kind === "notification" && <Bell className="w-4 h-4 text-amber-400" />}
                        {evt.kind === "haptic" && <Activity className="w-4 h-4 text-purple-400" />}
                        {evt.kind === "sensor" && <Sliders className="w-4 h-4 text-teal-400" />}
                        <div>
                          <div className="font-semibold text-[var(--text-primary)]">{evt.detail}</div>
                          <div className="text-[10px] text-[var(--text-muted)] uppercase">{evt.kind}</div>
                        </div>
                      </div>
                      {evt.value && (
                        <span className="text-[11px] font-mono font-semibold text-[var(--accent-primary)] bg-[var(--accent-subtle)] px-1.5 py-0.5 rounded">
                          {evt.value}
                        </span>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="text-[11.5px] text-[var(--text-muted)] p-2">
                    No hardware sensor calls recorded. Run <code>sim_betri()</code>, <code>sim_gps()</code>, or <code>sim_vibret(ms)</code> with <code>!&#123;sim&#125;</code>.
                  </div>
                )}
              </div>
            )}

            {/* 4. WEB & DB TAB */}
            {activeStageTab === "web_db" && (
              <div className="space-y-3">
                {/* HTTP Routes */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-primary)] flex items-center gap-1">
                    <Globe className="w-3 h-3" />
                    <span>Web Endpoints (!&#123;mbui&#125;)</span>
                  </div>
                  {appPreview?.httpRoutes && appPreview.httpRoutes.length > 0 ? (
                    appPreview.httpRoutes.map((route: HttpRoutePreview, idx: number) => (
                      <div
                        key={`route-${idx}-${route.path}`}
                        className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 text-xs flex items-center justify-between"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="px-1 py-0.2 rounded font-bold text-[9px] bg-emerald-950 text-emerald-300">
                            {route.method}
                          </span>
                          <span className="font-mono text-[var(--text-primary)]">{route.path}</span>
                        </div>
                        <span className="text-[10px] text-[var(--text-muted)] truncate max-w-[140px]">
                          {route.body}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-[11px] text-[var(--text-muted)]">No web routes configured.</div>
                  )}
                </div>

                {/* Database Tables */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-primary)] flex items-center gap-1">
                    <Database className="w-3 h-3" />
                    <span>Kanyo Table Store (!&#123;kanyo&#125;)</span>
                  </div>
                  {appPreview?.dbTables && Object.keys(appPreview.dbTables).length > 0 ? (
                    Object.entries(appPreview.dbTables).map(([tbl, records]: [string, Record<string, string | number | boolean>]) => (
                      <div
                        key={`table-${tbl}`}
                        className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 text-xs space-y-1"
                      >
                        <div className="font-bold text-[var(--accent-primary)] text-[11px] flex justify-between">
                          <span>Mesa: {tbl}</span>
                          <span className="text-[10px] text-[var(--text-muted)]">{Object.keys(records ?? {}).length} row(s)</span>
                        </div>
                        <div className="divide-y divide-[var(--border-hairline)] text-[10.5px]">
                          {Object.entries(records ?? {}).map(([k, v]: [string, string | number | boolean]) => (
                            <div key={`row-${tbl}-${k}`} className="py-0.5 flex justify-between">
                              <span className="text-[var(--text-secondary)]">{k}</span>
                              <span className="text-emerald-400 font-mono">{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-[11px] text-[var(--text-muted)]">No records in database.</div>
                  )}
                </div>
              </div>
            )}

            {/* 5. AI TAB */}
            {activeStageTab === "ai" && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-primary)] flex items-center gap-1 mb-1">
                  <Brain className="w-3.5 h-3.5" />
                  <span>Rieko Vector & Inference Outputs (!&#123;rieko&#125;)</span>
                </div>
                {appPreview?.aiOutputs && appPreview.aiOutputs.length > 0 ? (
                  appPreview.aiOutputs.map((ai: AiOutputPreview, idx: number) => (
                    <div
                      key={`ai-out-${idx}-${ai.op}`}
                      className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-[10px] text-[var(--accent-primary)] font-bold">
                        <span>{ai.op}()</span>
                        <span className="text-[9px] uppercase px-1 rounded bg-[var(--bg-surface-3)] text-emerald-300">
                          Tensor
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">Input: {ai.input}</div>
                      <div className="text-emerald-400 font-mono font-semibold pt-0.5">
                        &gt; {ai.output}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-[11.5px] text-[var(--text-muted)] p-2">
                    No vector AI operations recorded. Use <code>rieko_machiegni(v1, v2)</code> or <code>rieko_softmax(v)</code> with <code>!&#123;rieko&#125;</code>.
                  </div>
                )}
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
