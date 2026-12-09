import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Brain,
  Copy,
  Database,
  Dna,
  Gamepad2,
  Globe,
  Smartphone,
} from "lucide-react";

export interface BioSequenceRecord {
  id: string;
  description: string;
  sequence: string;
  length: number;
  gcPercent: number;
  counts: { A: number; C: number; G: number; T: number; U: number; N: number };
}

export interface BioVariantEvent {
  position: number;
  refBase: string;
  altBase: string;
  refId: string;
  altId: string;
  transition: boolean;
}

export interface BioPreviewData {
  sequences: BioSequenceRecord[];
  variants: BioVariantEvent[];
  alignment: {
    labels: string[];
    sequences: string[];
    conservation: number[];
    consensus: string;
  } | null;
  distanceMatrix: {
    labels: string[];
    values: number[][];
  } | null;
  newickTree: string | null;
  logs: string[];
}

export interface AppPreviewPayload {
  screens: Array<{ title: string; theme: string; widgets: Array<{ kind: string; label: string; value?: string }> }>;
  mobileEvents: Array<{ kind: string; detail: string; value?: string }>;
  httpRoutes: Array<{ method: string; path: string; status: number; body: string }>;
  dbTables: Record<string, Record<string, string>>;
  aiOutputs: Array<{ op: string; input: string; output: string }>;
  bio?: BioPreviewData;
}

export type PlaygroundDomain = "yath" | "simo" | "web" | "tugo" | "rieko";

interface TreeNode {
  name: string;
  length: number;
  children: TreeNode[];
}

function parseNewickTree(nwk: string): TreeNode | null {
  const s = nwk.trim().replace(/;$/, "");
  if (!s) return null;
  let pos = 0;

  const parseSubtree = (): TreeNode => {
    const node: TreeNode = { name: "", length: 0, children: [] };
    if (s[pos] === "(") {
      pos++; // '('
      while (pos < s.length) {
        node.children.push(parseSubtree());
        if (s[pos] === ",") {
          pos++;
        } else if (s[pos] === ")") {
          pos++;
          break;
        } else {
          break;
        }
      }
    }
    let label = "";
    while (pos < s.length && s[pos] !== ":" && s[pos] !== "," && s[pos] !== ")") {
      label += s[pos++];
    }
    node.name = label.trim();
    if (s[pos] === ":") {
      pos++;
      let numStr = "";
      while (pos < s.length && s[pos] !== "," && s[pos] !== ")") {
        numStr += s[pos++];
      }
      node.length = parseFloat(numStr) || 0;
    }
    return node;
  };

  return parseSubtree();
}

function baseBadgeColor(ch: string): string {
  switch (ch) {
    case "A":
      return "text-emerald-300";
    case "T":
    case "U":
      return "text-rose-300";
    case "G":
      return "text-amber-300";
    case "C":
      return "text-sky-300";
    default:
      return "text-slate-500";
  }
}

export const PlaygroundAndBioPanel: React.FC<{
  appPreview: AppPreviewPayload | null;
  initialDomain?: PlaygroundDomain;
}> = ({ appPreview, initialDomain = "yath" }) => {
  const [domain, setDomain] = useState<PlaygroundDomain>(initialDomain);
  const [copiedNewick, setCopiedNewick] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const bio = appPreview?.bio;
  const parsedTree = useMemo(
    () => (bio?.newickTree ? parseNewickTree(bio.newickTree) : null),
    [bio?.newickTree],
  );

  // Auto-select Yath · Bio whenever bio results arrive, or Simo/Web/Rieko if present
  useEffect(() => {
    if (bio && (bio.sequences.length > 0 || bio.newickTree || bio.distanceMatrix)) {
      setDomain("yath");
    } else if (appPreview && (appPreview.screens.length > 0 || appPreview.httpRoutes.length > 0)) {
      setDomain("simo");
    }
  }, [bio, appPreview]);

  // Interactive 2D Tugo Canvas Demo
  useEffect(() => {
    if (domain !== "tugo") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let t = 0;
    const draw = () => {
      t += 0.03;
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = "#0A0D12";
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "#1F242D";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 24) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const cx = w / 2 + Math.cos(t) * 68;
      const cy = h / 2 + Math.sin(t * 1.4) * 34;
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fillStyle = "#2DD4BF";
      ctx.fill();

      ctx.fillStyle = "#E2E8F0";
      ctx.font = "11px monospace";
      ctx.fillText(`Tugo 2D Frame · x=${Math.round(cx)} y=${Math.round(cy)}`, 12, 20);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [domain]);

  const handleCopyNewick = () => {
    if (!bio?.newickTree) return;
    void navigator.clipboard?.writeText(bio.newickTree);
    setCopiedNewick(true);
    setTimeout(() => setCopiedNewick(false), 1500);
  };

  // Recursive SVG dendrogram layout
  const treeSvg = useMemo(() => {
    if (!parsedTree) return null;
    const leaves: TreeNode[] = [];
    const collectLeaves = (n: TreeNode) => {
      if (n.children.length === 0) leaves.push(n);
      else n.children.forEach(collectLeaves);
    };
    collectLeaves(parsedTree);
    if (leaves.length === 0) return null;

    const width = 340;
    const rowH = 28;
    const height = Math.max(100, leaves.length * rowH + 24);
    const leafY = new Map<TreeNode, number>();
    leaves.forEach((lf, idx) => leafY.set(lf, 18 + idx * rowH));

    const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const texts: Array<{ x: number; y: number; text: string }> = [];

    const maxDepth = (n: TreeNode): number =>
      n.children.length === 0 ? 1 : 1 + Math.max(...n.children.map(maxDepth));
    const totalDepth = Math.max(1, maxDepth(parsedTree));

    const layout = (n: TreeNode, depth: number): number => {
      const x = 16 + (depth / totalDepth) * (width - 135);
      if (n.children.length === 0) {
        const y = leafY.get(n) ?? 20;
        texts.push({ x: x + 6, y: y + 4, text: n.name || "Node" });
        return y;
      }
      const childYs = n.children.map((c) => {
        const cy = layout(c, depth + 1);
        const cx = 16 + ((depth + 1) / totalDepth) * (width - 135);
        lines.push({ x1: x, y1: cy, x2: cx, y2: cy });
        return cy;
      });
      const minY = Math.min(...childYs);
      const maxY = Math.max(...childYs);
      lines.push({ x1: x, y1: minY, x2: x, y2: maxY });
      return (minY + maxY) / 2;
    };
    layout(parsedTree, 0);

    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full rounded border border-[#1F242D] bg-[#0A0D12]">
        {lines.map((ln, idx) => (
          <line
            key={idx}
            x1={ln.x1}
            y1={ln.y1}
            x2={ln.x2}
            y2={ln.y2}
            stroke="#2DD4BF"
            strokeWidth="1.5"
          />
        ))}
        {texts.map((t, idx) => (
          <text key={idx} x={t.x} y={t.y} fill="#E2E8F0" fontSize="10" fontFamily="monospace">
            {t.text}
          </text>
        ))}
      </svg>
    );
  }, [parsedTree]);

  return (
    <div data-testid="playground-bio-panel" className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-1 border-b border-[#1F242D] bg-[#101318] px-2.5 py-2 font-mono text-[10px]">
        <button
          type="button"
          data-testid="domain-tab-yath"
          onClick={() => setDomain("yath")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
            domain === "yath" ? "bg-[#161A21] font-semibold text-[#2DD4BF]" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Dna size={11} />
          <span>YATH · BIO</span>
        </button>
        <button
          type="button"
          data-testid="domain-tab-simo"
          onClick={() => setDomain("simo")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
            domain === "simo" ? "bg-[#161A21] font-semibold text-sky-300" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Smartphone size={11} />
          <span>SIMO</span>
        </button>
        <button
          type="button"
          data-testid="domain-tab-web"
          onClick={() => setDomain("web")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
            domain === "web" ? "bg-[#161A21] font-semibold text-amber-300" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Globe size={11} />
          <span>WEB · DB</span>
        </button>
        <button
          type="button"
          data-testid="domain-tab-tugo"
          onClick={() => setDomain("tugo")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
            domain === "tugo" ? "bg-[#161A21] font-semibold text-emerald-300" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Gamepad2 size={11} />
          <span>TUGO</span>
        </button>
        <button
          type="button"
          data-testid="domain-tab-rieko"
          onClick={() => setDomain("rieko")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
            domain === "rieko" ? "bg-[#161A21] font-semibold text-purple-300" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Brain size={11} />
          <span>RIEKO AI</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3 space-y-3 text-xs">
        {domain === "yath" && (
          <div data-testid="yath-bio-visualizer" className="space-y-3">
            {(!bio || (bio.sequences.length === 0 && !bio.distanceMatrix && !bio.newickTree)) ? (
              <div className="rounded border border-dashed border-[#1F242D] bg-[#0A0D12] p-4 font-mono text-[11px] text-slate-400">
                Open and run <span className="text-[#2DD4BF]">examples/yath_nech.aby</span> or call{" "}
                <span className="text-[#2DD4BF]">yath_som_fasta(...)</span>,{" "}
                <span className="text-[#2DD4BF]">yath_pimo_nuk(...)</span>, and{" "}
                <span className="text-[#2DD4BF]">yath_nj(...)</span> to visualize FASTA records, conservation, p-distance matrix, and Neighbor-Joining trees.
              </div>
            ) : (
              <>
                {/* FASTA Sequences & GC Composition */}
                {bio.sequences.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-200">
                      <span>FASTA Sequences ({bio.sequences.length})</span>
                      <span className="font-mono text-[10px] text-[#2DD4BF]">core.yath</span>
                    </div>
                    {bio.sequences.map((rec) => (
                      <div
                        key={rec.id}
                        className="rounded border border-[#1F242D] bg-[#0A0D12] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span className="font-semibold text-[#2DD4BF]">&gt;{rec.id}</span>
                          <span className="tabular-nums text-slate-400">
                            {rec.length} nt · GC <strong className="text-amber-300">{rec.gcPercent}%</strong>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-0.5 font-mono text-[10px] leading-tight">
                          {rec.sequence.slice(0, 64).split("").map((ch, idx) => (
                            <span key={idx} className={baseBadgeColor(ch)}>
                              {ch}
                            </span>
                          ))}
                          {rec.sequence.length > 64 && (
                            <span className="text-slate-500">+{rec.sequence.length - 64}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </section>
                )}

                {/* Nucleotide Substitutions */}
                {bio.variants.length > 0 && (
                  <section className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-200">
                      Nucleotide Differences ({bio.variants.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {bio.variants.slice(0, 24).map((v, idx) => (
                        <span
                          key={idx}
                          className="rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] tabular-nums"
                        >
                          <span className="text-slate-400">pos {v.position}: </span>
                          <span className="text-rose-300">{v.refBase}</span>
                          <span className="text-slate-500">→</span>
                          <span className="text-emerald-300">{v.altBase}</span>
                          <span className="ml-1 text-[9px] text-sky-300">
                            {v.transition ? "Ts" : "Tv"}
                          </span>
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {/* Pairwise p-distance matrix heatmap */}
                {bio.distanceMatrix && bio.distanceMatrix.labels.length > 0 && (
                  <section className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-200">
                      Pairwise Evolutionary p-Distance Matrix
                    </div>
                    <div className="overflow-auto rounded border border-[#1F242D] bg-[#0A0D12]">
                      <table className="w-full border-collapse font-mono text-[10px] tabular-nums">
                        <thead>
                          <tr className="border-b border-[#1F242D] text-slate-400">
                            <th className="p-1.5 text-left">ID</th>
                            {bio.distanceMatrix.labels.map((lbl) => (
                              <th key={lbl} className="p-1.5 text-right">{lbl.slice(0, 9)}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {bio.distanceMatrix.labels.map((lbl, rIdx) => (
                            <tr key={lbl} className="border-b border-[#1F242D]/50">
                              <td className="p-1.5 text-slate-300">{lbl.slice(0, 12)}</td>
                              {bio.distanceMatrix!.values[rIdx].map((val, cIdx) => {
                                const alpha = Math.min(0.45, val * 3.5);
                                return (
                                  <td
                                    key={cIdx}
                                    className="p-1.5 text-right text-slate-200"
                                    style={{
                                      backgroundColor:
                                        val === 0 ? "transparent" : `rgba(45, 212, 191, ${alpha.toFixed(2)})`,
                                    }}
                                  >
                                    {val.toFixed(4)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {/* Neighbor-Joining Tree + Newick */}
                {bio.newickTree && (
                  <section className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-200">
                        Neighbor-Joining Tree
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyNewick}
                        className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] text-[#2DD4BF]"
                      >
                        <Copy size={10} />
                        <span>{copiedNewick ? "Copied" : "Copy Newick"}</span>
                      </button>
                    </div>
                    {treeSvg}
                    <pre className="overflow-auto rounded border border-[#1F242D] bg-[#0A0D12] p-2 font-mono text-[10px] text-slate-300">
                      {bio.newickTree}
                    </pre>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {domain === "simo" && (
          <div className="space-y-2.5">
            {appPreview?.screens.length ? (
              appPreview.screens.map((sc, i) => (
                <div key={i} className="mx-auto max-w-[260px] rounded-xl border-2 border-[#1F242D] bg-[#0A0D12] p-3 space-y-2">
                  <div className="border-b border-[#1F242D] pb-1.5 font-mono text-[11px] font-semibold text-[#2DD4BF]">
                    {sc.title}
                  </div>
                  {sc.widgets.map((w, wi) => (
                    <div key={wi} className="rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1.5 text-[11px]">
                      <div className="text-slate-300">{w.label}</div>
                      {w.value && <div className="font-mono text-[#2DD4BF]">{w.value}</div>}
                    </div>
                  ))}
                </div>
              ))
            ) : (
              <div className="rounded border border-dashed border-[#1F242D] bg-[#0A0D12] p-4 font-mono text-[11px] text-slate-500">
                Call `neno_skirin(...)` and `sim_*` hardware builtins in Abuya to preview Mobile UI screens and sensor events.
              </div>
            )}
          </div>
        )}

        {domain === "web" && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
              <Database size={12} />
              <span>HTTP Routes ({appPreview?.httpRoutes.length ?? 0}) & Kanyo DB</span>
            </div>
            {(appPreview?.httpRoutes ?? []).map((rt, i) => (
              <div key={i} className="rounded border border-[#1F242D] bg-[#0A0D12] p-2 font-mono text-[11px]">
                <span className="text-emerald-300">{rt.method}</span>{" "}
                <span className="text-slate-200">{rt.path}</span>{" "}
                <span className="text-slate-500">[{rt.status}]</span>
                <div className="mt-1 text-[10px] text-slate-400">{rt.body}</div>
              </div>
            ))}
            {Object.entries(appPreview?.dbTables ?? {}).map(([table, rows]) => (
              <div key={table} className="rounded border border-[#1F242D] bg-[#0A0D12] p-2 font-mono text-[10px]">
                <div className="mb-1 text-[#2DD4BF]">Table: {table}</div>
                {Object.entries(rows).map(([k, v]) => (
                  <div key={k} className="flex justify-between text-slate-300">
                    <span>{k}</span>
                    <span className="text-amber-300">{v}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        {domain === "tugo" && (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-emerald-300">Tugo 2D Canvas Engine</div>
            <canvas ref={canvasRef} width={340} height={180} className="w-full rounded border border-[#1F242D]" />
          </div>
        )}

        {domain === "rieko" && (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-purple-300">Rieko AI Telemetry</div>
            {(appPreview?.aiOutputs ?? []).length === 0 ? (
              <div className="rounded border border-dashed border-[#1F242D] bg-[#0A0D12] p-4 font-mono text-[11px] text-slate-500">
                Run `rieko_machiegni(...)` vector similarity calls to inspect Rieko AI telemetry.
              </div>
            ) : (
              appPreview!.aiOutputs.map((o, idx) => (
                <div key={idx} className="rounded border border-[#1F242D] bg-[#0A0D12] p-2 font-mono text-[10px]">
                  <div className="text-purple-300">{o.op}</div>
                  <div className="text-slate-400">{o.input}</div>
                  <div className="text-[#2DD4BF]">=&gt; {o.output}</div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
