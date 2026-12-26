import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Brain,
  Check,
  Code,
  Copy,
  Database,
  Dna,
  Download,
  Eye,
  Gamepad2,
  GitCommitHorizontal,
  Globe,
  Grid2x2,
  Layers,
  LayoutGrid,
  Palette,
  Plus,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
} from "lucide-react";
import { computeGenomicDotplot } from "../language/bioDotplot";
import {
  BUILTIN_UI_LIBRARY,
  downloadTailwindHtmlFile,
  generateAbuyaCodeSnippet,
  generateTailwindHtml,
  type CanvasComponentItem,
  type ComponentTemplate,
} from "../language/uiuxExport";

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

export interface UiUxPreviewData {
  tokens: Array<{ name: string; category: string; value: string; role?: string }>;
  typographyScale: Array<{ role: string; fontFamily: string; sizePx: number; weight: number; lineHeight: number }>;
  layouts: Array<{ name: string; columns: number; gutterPx: number; breakpoint: "mobile" | "tablet" | "desktop" }>;
  components: Array<{ name: string; kind: string; variant: string; label: string; state: string }>;
  audits: Array<{ pair: string; fg: string; bg: string; ratio: number; wcagAA: boolean; wcagAAA: boolean; recommendation: string }>;
  flows: Array<{ fromScreen: string; trigger: string; toScreen: string; transition: string }>;
  a11yScore: number | null;
  logs: string[];
}

export interface AppPreviewPayload {
  screens: Array<{ title: string; theme: string; widgets: Array<{ kind: string; label: string; value?: string }> }>;
  mobileEvents: Array<{ kind: string; detail: string; value?: string }>;
  httpRoutes: Array<{ method: string; path: string; status: number; body: string }>;
  dbTables: Record<string, Record<string, string>>;
  aiOutputs: Array<{ op: string; input: string; output: string }>;
  bio?: BioPreviewData;
  uiux?: UiUxPreviewData;
}

export type PlaygroundDomain = "yath" | "uiux" | "simo" | "web" | "tugo" | "rieko";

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

function computeKmerFrequencies(seq: string, k: number = 3): Array<{ kmer: string; count: number; freq: number }> {
  const upper = seq.toUpperCase();
  const counts = new Map<string, number>();
  let total = 0;
  for (let i = 0; i <= upper.length - k; i++) {
    const kmer = upper.slice(i, i + k);
    if (!/[^ATCGN]/.test(kmer)) {
      counts.set(kmer, (counts.get(kmer) ?? 0) + 1);
      total++;
    }
  }
  const result: Array<{ kmer: string; count: number; freq: number }> = [];
  for (const [kmer, count] of counts.entries()) {
    result.push({
      kmer,
      count,
      freq: total > 0 ? Number((count / total).toFixed(4)) : 0,
    });
  }
  result.sort((a, b) => b.count - a.count);
  return result;
}

function generateDotplotSvgString(
  dotplot: import("../language/bioDotplot").GenomicDotplotResult,
  activeSeqX: { id: string; sequence: string },
  activeSeqY: { id: string; sequence: string },
  showRevComp: boolean,
): string {
  const svgSize = 560;
  const padLeft = 60;
  const padBottom = 50;
  const padTop = 30;
  const padRight = 30;
  const plotW = svgSize - padLeft - padRight;
  const plotH = svgSize - padTop - padBottom;
  const maxX = Math.max(1, dotplot.lenX);
  const maxY = Math.max(1, dotplot.lenY);
  const cellW = Math.max(2, (plotW / maxX) * Math.max(1, dotplot.windowSize * 0.65));
  const cellH = Math.max(2, (plotH / maxY) * Math.max(1, dotplot.windowSize * 0.65));
  const toSvgX = (pos0: number) => padLeft + (pos0 / maxX) * plotW;
  const toSvgY = (pos0: number) => padTop + (pos0 / maxY) * plotH;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgSize} ${svgSize}" width="${svgSize}" height="${svgSize}" style="background:#07090D; font-family:monospace;">`;
  svg += `<rect width="${svgSize}" height="${svgSize}" fill="#07090D"/>`;
  svg += `<text x="${padLeft}" y="20" fill="#2DD4BF" font-size="14" font-weight="bold">Abuya Genomic Dotplot: ${activeSeqX.id} vs ${activeSeqY.id}</text>`;

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  ticks.forEach((t) => {
    const gx = padLeft + t * plotW;
    const gy = padTop + t * plotH;
    const labelX = Math.max(1, Math.round(t * maxX));
    const labelY = Math.max(1, Math.round(t * maxY));
    svg += `<line x1="${gx}" y1="${padTop}" x2="${gx}" y2="${padTop + plotH}" stroke="#161A21" stroke-width="1"/>`;
    svg += `<line x1="${padLeft}" y1="${gy}" x2="${padLeft + plotW}" y2="${gy}" stroke="#161A21" stroke-width="1"/>`;
    svg += `<text x="${gx}" y="${padTop + plotH + 16}" fill="#94A3B8" font-size="9" text-anchor="middle">${t === 0 ? 1 : labelX}</text>`;
    svg += `<text x="${padLeft - 8}" y="${gy + 4}" fill="#94A3B8" font-size="9" text-anchor="end">${t === 0 ? 1 : labelY}</text>`;
  });

  svg += `<rect x="${padLeft}" y="${padTop}" width="${plotW}" height="${plotH}" fill="none" stroke="#1F242D" stroke-width="1.5"/>`;
  const diagMin = Math.min(maxX, maxY);
  svg += `<line x1="${toSvgX(0)}" y1="${toSvgY(0)}" x2="${toSvgX(diagMin)}" y2="${toSvgY(diagMin)}" stroke="#334155" stroke-dasharray="4 4" stroke-width="1"/>`;

  if (showRevComp) {
    dotplot.reversePoints.forEach((pt) => {
      svg += `<rect x="${toSvgX(pt.x)}" y="${toSvgY(pt.y)}" width="${Math.max(2, cellW * 0.8)}" height="${Math.max(2, cellH * 0.8)}" fill="#F59E0B" opacity="0.6"/>`;
    });
  }

  dotplot.forwardPoints.forEach((pt) => {
    svg += `<rect x="${toSvgX(pt.x)}" y="${toSvgY(pt.y)}" width="${cellW}" height="${cellH}" fill="#2DD4BF" opacity="0.75"/>`;
  });

  dotplot.diagonalMismatches.forEach((mm) => {
    svg += `<circle cx="${toSvgX(mm.pos - 1) + 2}" cy="${toSvgY(mm.pos - 1) + 2}" r="2.5" fill="#FB7185" opacity="0.9"/>`;
  });

  svg += `<text x="${padLeft + plotW / 2}" y="${svgSize - 12}" fill="#CBD5E1" font-size="10" text-anchor="middle">X: ${activeSeqX.id} (${dotplot.lenX} nt) · Identity: ${dotplot.identityPercent}%</text>`;
  svg += `</svg>`;
  return svg;
}

function generateKmerChartSvgString(
  seqId: string,
  kmers: Array<{ kmer: string; count: number; freq: number }>,
  k: number,
): string {
  const top = kmers.slice(0, 18);
  const svgW = 600;
  const svgH = 360;
  const padL = 50;
  const padB = 70;
  const padT = 30;
  const padR = 20;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const maxCount = Math.max(1, ...top.map((t) => t.count));
  const barW = Math.max(10, plotW / Math.max(1, top.length) - 6);

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" style="background:#07090D; font-family:monospace;">`;
  svg += `<rect width="${svgW}" height="${svgH}" fill="#07090D"/>`;
  svg += `<text x="${padL}" y="20" fill="#2DD4BF" font-size="13" font-weight="bold">Abuya K-mer Frequency Analysis (${k}-mer) — ${seqId}</text>`;

  for (let i = 0; i <= 4; i++) {
    const y = padT + (i / 4) * plotH;
    const val = Math.round(maxCount * (1 - i / 4));
    svg += `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#161A21" stroke-width="1"/>`;
    svg += `<text x="${padL - 8}" y="${y + 4}" fill="#94A3B8" font-size="9" text-anchor="end">${val}</text>`;
  }

  top.forEach((item, idx) => {
    const x = padL + idx * (plotW / top.length) + 3;
    const h = (item.count / maxCount) * plotH;
    const y = padT + plotH - h;
    svg += `<rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="#2DD4BF" rx="2" opacity="0.85"/>`;
    svg += `<text x="${x + barW / 2}" y="${padT + plotH + 16}" fill="#CBD5E1" font-size="8" text-anchor="middle" transform="rotate(-35 ${x + barW / 2} ${padT + plotH + 16})">${item.kmer}</text>`;
  });

  svg += `<text x="${padL + plotW / 2}" y="${svgH - 10}" fill="#94A3B8" font-size="10" text-anchor="middle">Top ${top.length} ${k}-mers by frequency count</text>`;
  svg += `</svg>`;
  return svg;
}

function computeKmerDistanceMatrix(
  sequences: Array<{ id: string; sequence: string }>,
  k: number = 3,
): { labels: string[]; values: number[][] } {
  const labels = sequences.map((s) => s.id);
  const n = sequences.length;
  const vectors = sequences.map((s) => {
    const freqs = computeKmerFrequencies(s.sequence, k);
    const map = new Map<string, number>();
    freqs.forEach((f) => map.set(f.kmer, f.freq));
    return map;
  });

  const allKmers = new Set<string>();
  vectors.forEach((v) => v.forEach((_, kmer) => allKmers.add(kmer)));
  const kmerList = Array.from(allKmers);

  const values: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        values[i][j] = 0;
        continue;
      }
      const v1 = vectors[i];
      const v2 = vectors[j];
      let sumSq = 0;
      kmerList.forEach((kmer) => {
        const f1 = v1.get(kmer) ?? 0;
        const f2 = v2.get(kmer) ?? 0;
        const diff = f1 - f2;
        sumSq += diff * diff;
      });
      const dist = Math.sqrt(sumSq);
      values[i][j] = Number(dist.toFixed(4));
    }
  }
  return { labels, values };
}

function generateKmerHeatmapSvgString(
  matrix: { labels: string[]; values: number[][] },
  k: number,
): string {
  const n = matrix.labels.length;
  const cellSize = Math.max(30, Math.min(60, 360 / Math.max(1, n)));
  const padL = 90;
  const padT = 90;
  const size = padL + n * cellSize + 30;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" style="background:#07090D; font-family:monospace;">`;
  svg += `<rect width="${size}" height="${size}" fill="#07090D"/>`;
  svg += `<text x="${padL}" y="25" fill="#2DD4BF" font-size="13" font-weight="bold">Abuya ${k}-mer Frequency Distance Heatmap</text>`;

  const maxVal = Math.max(0.001, ...matrix.values.flat());

  matrix.labels.forEach((lbl, r) => {
    svg += `<text x="${padL - 8}" y="${padT + r * cellSize + cellSize / 2 + 4}" fill="#CBD5E1" font-size="9" text-anchor="end">${lbl}</text>`;
    svg += `<text x="${padL + r * cellSize + cellSize / 2}" y="${padT - 8}" fill="#CBD5E1" font-size="9" text-anchor="middle" transform="rotate(-45 ${padL + r * cellSize + cellSize / 2} ${padT - 8})">${lbl}</text>`;

    for (let c = 0; c < n; c++) {
      const val = matrix.values[r][c];
      const ratio = Math.min(1, val / maxVal);
      const alpha = Math.max(0.1, ratio);
      const fill = r === c ? "#161A21" : `rgba(45, 212, 191, ${alpha.toFixed(2)})`;
      svg += `<rect x="${padL + c * cellSize}" y="${padT + r * cellSize}" width="${cellSize - 2}" height="${cellSize - 2}" fill="${fill}" rx="2"/>`;
      svg += `<text x="${padL + c * cellSize + cellSize / 2}" y="${padT + r * cellSize + cellSize / 2 + 3}" fill="#E2E8F0" font-size="8.5" text-anchor="middle">${val.toFixed(3)}</text>`;
    }
  });

  svg += `</svg>`;
  return svg;
}

function downloadSvgBlob(svgContent: string, filename: string) {
  const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadPngFromSvg(svgContent: string, filename: string) {
  const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width || 800;
    canvas.height = img.height || 800;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#07090D";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

export const PlaygroundAndBioPanel: React.FC<{
  appPreview: AppPreviewPayload | null;
  initialDomain?: PlaygroundDomain;
}> = ({ appPreview, initialDomain = "yath" }) => {
  const [domain, setDomain] = useState<PlaygroundDomain>(initialDomain);
  const [copiedNewick, setCopiedNewick] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const bio = appPreview?.bio;
  const uiux = appPreview?.uiux;
  const [uxBreakpoint, setUxBreakpoint] = useState<"mobile" | "tablet" | "desktop">("desktop");
  const [liveFg, setLiveFg] = useState("#E2E8F0");
  const [liveBg, setLiveBg] = useState("#0A0D12");

  const liveContrast = useMemo(() => {
    const parseHex = (h: string) => {
      let c = h.trim().replace(/^#/, "");
      if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
      if (!/^[0-9a-fA-F]{6}$/.test(c)) return [15, 23, 42];
      const n = parseInt(c, 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const lum = (h: string) => {
      const [r, g, b] = parseHex(h).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const l1 = lum(liveFg);
    const l2 = lum(liveBg);
    const ratio = Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
    return { ratio, aa: ratio >= 4.5, aaa: ratio >= 7.0 };
  }, [liveFg, liveBg]);

  const [uiuxSubTab, setUiuxSubTab] = useState<"canvas" | "library" | "export" | "tokens">("canvas");
  const [canvasComponents, setCanvasComponents] = useState<CanvasComponentItem[]>([
    {
      id: "comp_nav_0",
      kind: "navbar",
      label: "Header Navigation",
      variant: "primary",
      title: "Abuya Studio",
      description: "Overview · Yath Bio · Design System · Docs",
      badge: "v1.0",
      actionText: "Chak Tich",
    },
    {
      id: "comp_hero_1",
      kind: "hero",
      label: "Hero Showcase",
      variant: "accent",
      title: "Pure Dholuo High-Performance Apps",
      description: "Lossless CST, SSA optimization, C99 native runtime, and WebAssembly targeting.",
      badge: "100% Pure Dholuo",
      actionText: "Start Building",
    },
    {
      id: "comp_features_2",
      kind: "features",
      label: "Feature Grid",
      variant: "secondary",
      title: "Architecture & Capabilities",
      description: "Type safety, deterministic cleanup, and fine-grained sandbox tokens.",
    },
    {
      id: "comp_footer_3",
      kind: "footer",
      label: "Footer Bar",
      variant: "minimal",
      title: "Abuya Language Foundation",
      description: "Open Source · Dholuo First Language Architecture",
      badge: "2026",
    },
  ]);
  const [copiedTailwind, setCopiedTailwind] = useState(false);
  const [copiedAbuya, setCopiedAbuya] = useState(false);
  const [exportFullDoc, setExportFullDoc] = useState(true);

  const handleAddCanvasComponent = (tmpl: ComponentTemplate) => {
    const newItem: CanvasComponentItem = {
      id: `${tmpl.kind}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      kind: tmpl.kind,
      label: tmpl.label,
      variant: tmpl.variant,
      title: tmpl.title,
      description: tmpl.description,
      badge: tmpl.badge,
      actionText: tmpl.actionText,
    };
    setCanvasComponents((prev) => [...prev, newItem]);
    setUiuxSubTab("canvas");
  };

  const handleRemoveCanvasComponent = (id: string) => {
    setCanvasComponents((prev) => prev.filter((c) => c.id !== id));
  };

  const handleMoveCanvasComponent = (index: number, direction: "up" | "down") => {
    setCanvasComponents((prev) => {
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[targetIndex];
      copy[targetIndex] = temp;
      return copy;
    });
  };

  const handleCopyTailwind = () => {
    const html = generateTailwindHtml(uiux ?? null, canvasComponents, { fullDocument: exportFullDoc });
    void navigator.clipboard?.writeText(html);
    setCopiedTailwind(true);
    setTimeout(() => setCopiedTailwind(false), 2000);
  };

  const handleCopyAbuyaSnippet = () => {
    const snippet = generateAbuyaCodeSnippet(canvasComponents);
    void navigator.clipboard?.writeText(snippet);
    setCopiedAbuya(true);
    setTimeout(() => setCopiedAbuya(false), 2000);
  };

  const handleDownloadTailwind = () => {
    const html = generateTailwindHtml(uiux ?? null, canvasComponents, { fullDocument: true });
    downloadTailwindHtmlFile(html, "abuya-layout-prototype.html");
  };

  const [dotSeqXIdx, setDotSeqXIdx] = useState(0);
  const [dotSeqYIdx, setDotSeqYIdx] = useState(1);
  const [dotWindow, setDotWindow] = useState<1 | 3 | 5 | 7>(3);
  const [dotRelaxed, setDotRelaxed] = useState(false);
  const [dotShowRevComp, setDotShowRevComp] = useState(true);
  const [dotHover, setDotHover] = useState<{ x: number; y: number } | null>(null);

  const dotSeqChoices = useMemo(() => {
    if (bio?.sequences && bio.sequences.length >= 2) {
      return bio.sequences.map((s) => ({ id: s.id, sequence: s.sequence }));
    }
    if (bio?.alignment && bio.alignment.sequences.length >= 2) {
      return bio.alignment.labels.map((id, i) => ({
        id,
        sequence: bio.alignment!.sequences[i] ?? "",
      }));
    }
    return [];
  }, [bio?.sequences, bio?.alignment]);

  useEffect(() => {
    if (dotSeqChoices.length >= 2) {
      setDotSeqXIdx((prev) => (prev < dotSeqChoices.length ? prev : 0));
      setDotSeqYIdx((prev) =>
        prev < dotSeqChoices.length ? prev : Math.min(1, dotSeqChoices.length - 1),
      );
    }
  }, [dotSeqChoices.length]);

  const activeSeqX = dotSeqChoices[dotSeqXIdx] ?? dotSeqChoices[0] ?? null;
  const activeSeqY = dotSeqChoices[dotSeqYIdx] ?? dotSeqChoices[1] ?? dotSeqChoices[0] ?? null;

  const dotplot = useMemo(() => {
    if (!activeSeqX || !activeSeqY) return null;
    const threshold = dotRelaxed ? Math.max(1, Math.ceil(dotWindow * 0.7)) : dotWindow;
    return computeGenomicDotplot(activeSeqX.sequence, activeSeqY.sequence, {
      windowSize: dotWindow,
      threshold,
      includeReverseComplement: dotShowRevComp,
    });
  }, [activeSeqX, activeSeqY, dotWindow, dotRelaxed, dotShowRevComp]);

  const [kmerK, setKmerK] = useState<2 | 3 | 4>(3);
  const [kmerSeqIdx, setKmerSeqIdx] = useState(0);

  const kmerSeqChoices = useMemo(() => {
    if (bio?.sequences && bio.sequences.length > 0) {
      return bio.sequences.map((s) => ({ id: s.id, sequence: s.sequence }));
    }
    if (dotSeqChoices.length > 0) return dotSeqChoices;
    return [];
  }, [bio?.sequences, dotSeqChoices]);

  const activeKmerSeq = kmerSeqChoices[kmerSeqIdx] ?? kmerSeqChoices[0] ?? null;

  const kmerFrequencies = useMemo(() => {
    if (!activeKmerSeq) return [];
    return computeKmerFrequencies(activeKmerSeq.sequence, kmerK);
  }, [activeKmerSeq, kmerK]);

  const handleExportDotplotSvg = () => {
    if (!dotplot || !activeSeqX || !activeSeqY) return;
    const svg = generateDotplotSvgString(dotplot, activeSeqX, activeSeqY, dotShowRevComp);
    downloadSvgBlob(svg, `abuya-dotplot-${activeSeqX.id}-${activeSeqY.id}.svg`);
  };

  const handleExportDotplotPng = () => {
    if (!dotplot || !activeSeqX || !activeSeqY) return;
    const svg = generateDotplotSvgString(dotplot, activeSeqX, activeSeqY, dotShowRevComp);
    downloadPngFromSvg(svg, `abuya-dotplot-${activeSeqX.id}-${activeSeqY.id}.png`);
  };

  const handleExportKmerSvg = () => {
    if (!activeKmerSeq) return;
    const svg = generateKmerChartSvgString(activeKmerSeq.id, kmerFrequencies, kmerK);
    downloadSvgBlob(svg, `abuya-kmer-${kmerK}mer-${activeKmerSeq.id}.svg`);
  };

  const handleExportKmerPng = () => {
    if (!activeKmerSeq) return;
    const svg = generateKmerChartSvgString(activeKmerSeq.id, kmerFrequencies, kmerK);
    downloadPngFromSvg(svg, `abuya-kmer-${kmerK}mer-${activeKmerSeq.id}.png`);
  };

  const [kmerHeatmapK, setKmerHeatmapK] = useState<2 | 3 | 4>(3);

  const kmerHeatmapMatrix = useMemo(() => {
    if (kmerSeqChoices.length === 0) return null;
    return computeKmerDistanceMatrix(kmerSeqChoices, kmerHeatmapK);
  }, [kmerSeqChoices, kmerHeatmapK]);

  const handleExportKmerHeatmapSvg = () => {
    if (!kmerHeatmapMatrix) return;
    const svg = generateKmerHeatmapSvgString(kmerHeatmapMatrix, kmerHeatmapK);
    downloadSvgBlob(svg, `abuya-kmer-heatmap-${kmerHeatmapK}mer.svg`);
  };

  const handleExportKmerHeatmapPng = () => {
    if (!kmerHeatmapMatrix) return;
    const svg = generateKmerHeatmapSvgString(kmerHeatmapMatrix, kmerHeatmapK);
    downloadPngFromSvg(svg, `abuya-kmer-heatmap-${kmerHeatmapK}mer.png`);
  };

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
          data-testid="domain-tab-uiux"
          onClick={() => setDomain("uiux")}
          className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
            domain === "uiux" ? "bg-[#161A21] font-semibold text-pink-300" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Palette size={11} />
          <span>UI/UX</span>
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

                {/* Genomic Dotplot Comparison Matrix */}
                {dotplot && activeSeqX && activeSeqY && (
                  <section data-testid="yath-dotplot-view" className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                        <Grid2x2 size={12} className="text-[#2DD4BF]" />
                        <span>Genomic Dotplot Comparison Matrix</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-[#2DD4BF] tabular-nums">
                          {dotplot.identityPercent}% id · max run {dotplot.longestForwardRun} nt
                        </span>
                        <button
                          type="button"
                          onClick={handleExportDotplotSvg}
                          className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] text-[#2DD4BF] hover:border-[#2DD4BF]/50"
                        >
                          <Download size={10} />
                          <span>Export SVG</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleExportDotplotPng}
                          className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] text-teal-300 hover:border-teal-400/50"
                        >
                          <Download size={10} />
                          <span>Export PNG</span>
                        </button>
                      </div>
                    </div>

                    <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2 space-y-2">
                      {/* Controls */}
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                        <label className="flex items-center gap-1 text-slate-400">
                          <span className="shrink-0 text-slate-500">X:</span>
                          <select
                            data-testid="dotplot-select-x"
                            value={dotSeqXIdx}
                            onChange={(e) => setDotSeqXIdx(Number(e.target.value))}
                            className="min-w-0 flex-1 rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 text-slate-200 focus:border-[#2DD4BF] focus:outline-none"
                          >
                            {dotSeqChoices.map((s, idx) => (
                              <option key={`${s.id}-x-${idx}`} value={idx}>
                                {s.id} ({s.sequence.length} nt)
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-center gap-1 text-slate-400">
                          <span className="shrink-0 text-slate-500">Y:</span>
                          <select
                            data-testid="dotplot-select-y"
                            value={dotSeqYIdx}
                            onChange={(e) => setDotSeqYIdx(Number(e.target.value))}
                            className="min-w-0 flex-1 rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 text-slate-200 focus:border-[#2DD4BF] focus:outline-none"
                          >
                            {dotSeqChoices.map((s, idx) => (
                              <option key={`${s.id}-y-${idx}`} value={idx}>
                                {s.id} ({s.sequence.length} nt)
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px]">
                        <div className="flex items-center gap-1">
                          <span className="text-slate-500">k-mer:</span>
                          {([1, 3, 5, 7] as const).map((w) => (
                            <button
                              key={w}
                              type="button"
                              data-testid={`dotplot-win-${w}`}
                              onClick={() => setDotWindow(w)}
                              className={`rounded border px-1.5 py-0.5 transition ${
                                dotWindow === w
                                  ? "border-[#2DD4BF]/60 bg-[#161A21] font-semibold text-[#2DD4BF]"
                                  : "border-[#1F242D] bg-[#101318] text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              {w}bp
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            data-testid="dotplot-threshold-toggle"
                            onClick={() => setDotRelaxed((v) => !v)}
                            className={`rounded border px-1.5 py-0.5 transition ${
                              dotRelaxed
                                ? "border-sky-500/50 bg-sky-500/10 text-sky-300"
                                : "border-[#1F242D] bg-[#101318] text-slate-300"
                            }`}
                          >
                            {dotRelaxed ? `Relaxed (${dotplot.threshold}/${dotplot.windowSize})` : `Exact (${dotplot.windowSize}/${dotplot.windowSize})`}
                          </button>
                          <button
                            type="button"
                            data-testid="dotplot-revcomp-toggle"
                            onClick={() => setDotShowRevComp((v) => !v)}
                            className={`rounded border px-1.5 py-0.5 transition ${
                              dotShowRevComp
                                ? "border-amber-500/50 bg-amber-500/10 text-amber-300"
                                : "border-[#1F242D] bg-[#101318] text-slate-400"
                            }`}
                          >
                            +/- RevComp
                          </button>
                        </div>
                      </div>

                      {/* Interactive SVG Dotplot Matrix */}
                      {(() => {
                        const svgSize = 280;
                        const padLeft = 34;
                        const padBottom = 26;
                        const padTop = 10;
                        const padRight = 10;
                        const plotW = svgSize - padLeft - padRight;
                        const plotH = svgSize - padTop - padBottom;
                        const maxX = Math.max(1, dotplot.lenX);
                        const maxY = Math.max(1, dotplot.lenY);
                        const cellW = Math.max(2, Math.min(8, (plotW / maxX) * Math.max(1, dotplot.windowSize * 0.65)));
                        const cellH = Math.max(2, Math.min(8, (plotH / maxY) * Math.max(1, dotplot.windowSize * 0.65)));
                        const toSvgX = (pos0: number) => padLeft + (pos0 / maxX) * plotW;
                        const toSvgY = (pos0: number) => padTop + (pos0 / maxY) * plotH;

                        const ticks = [0, 0.25, 0.5, 0.75, 1];
                        const diagMin = Math.min(maxX, maxY);

                        return (
                          <svg
                            data-testid="yath-dotplot-svg"
                            viewBox={`0 0 ${svgSize} ${svgSize}`}
                            className="w-full cursor-crosshair rounded border border-[#1F242D] bg-[#07090D]"
                            onMouseMove={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              const sx = ((e.clientX - rect.left) / rect.width) * svgSize;
                              const sy = ((e.clientY - rect.top) / rect.height) * svgSize;
                              const gx = Math.floor(((sx - padLeft) / plotW) * maxX);
                              const gy = Math.floor(((sy - padTop) / plotH) * maxY);
                              if (gx >= 0 && gx < maxX && gy >= 0 && gy < maxY) {
                                setDotHover({ x: gx, y: gy });
                              } else {
                                setDotHover(null);
                              }
                            }}
                            onMouseLeave={() => setDotHover(null)}
                          >
                            {/* Coordinate gridlines */}
                            {ticks.map((t, idx) => {
                              const gx = padLeft + t * plotW;
                              const gy = padTop + t * plotH;
                              const labelX = Math.max(1, Math.round(t * maxX));
                              const labelY = Math.max(1, Math.round(t * maxY));
                              return (
                                <g key={idx}>
                                  <line x1={gx} y1={padTop} x2={gx} y2={padTop + plotH} stroke="#161A21" strokeWidth="1" />
                                  <line x1={padLeft} y1={gy} x2={padLeft + plotW} y2={gy} stroke="#161A21" strokeWidth="1" />
                                  <text x={gx} y={padTop + plotH + 11} fill="#64748B" fontSize="7" textAnchor="middle" fontFamily="monospace">
                                    {t === 0 ? 1 : labelX}
                                  </text>
                                  <text x={padLeft - 4} y={gy + 3} fill="#64748B" fontSize="7" textAnchor="end" fontFamily="monospace">
                                    {t === 0 ? 1 : labelY}
                                  </text>
                                </g>
                              );
                            })}

                            {/* Plot frame & reference diagonal */}
                            <rect x={padLeft} y={padTop} width={plotW} height={plotH} fill="none" stroke="#1F242D" strokeWidth="1" />
                            <line
                              x1={toSvgX(0)}
                              y1={toSvgY(0)}
                              x2={toSvgX(diagMin)}
                              y2={toSvgY(diagMin)}
                              stroke="#334155"
                              strokeDasharray="3 3"
                              strokeWidth="0.75"
                            />

                            {/* Reverse-complement inverted hits */}
                            {dotplot.reversePoints.slice(0, 2400).map((pt, i) => (
                              <rect
                                key={`r-${i}`}
                                x={toSvgX(pt.x)}
                                y={toSvgY(pt.y)}
                                width={Math.max(1.8, cellW * 0.8)}
                                height={Math.max(1.8, cellH * 0.8)}
                                fill="#F59E0B"
                                opacity={0.45 + 0.45 * (pt.matches / pt.windowSize)}
                              />
                            ))}

                            {/* Forward synteny hits */}
                            {dotplot.forwardPoints.slice(0, 3200).map((pt, i) => (
                              <rect
                                key={`f-${i}`}
                                x={toSvgX(pt.x)}
                                y={toSvgY(pt.y)}
                                width={cellW}
                                height={cellH}
                                fill="#2DD4BF"
                                opacity={0.55 + 0.45 * (pt.matches / pt.windowSize)}
                              />
                            ))}

                            {/* Diagonal mismatch highlight ticks */}
                            {dotplot.diagonalMismatches.slice(0, 120).map((mm, i) => (
                              <circle
                                key={`m-${i}`}
                                cx={toSvgX(mm.pos - 1) + 1.5}
                                cy={toSvgY(mm.pos - 1) + 1.5}
                                r={2}
                                fill="#FB7185"
                                opacity={0.85}
                              />
                            ))}

                            {/* Hover crosshair */}
                            {dotHover && (
                              <g pointerEvents="none">
                                <line
                                  x1={toSvgX(dotHover.x)}
                                  y1={padTop}
                                  x2={toSvgX(dotHover.x)}
                                  y2={padTop + plotH}
                                  stroke="#38BDF8"
                                  strokeDasharray="2 2"
                                  strokeWidth="0.8"
                                />
                                <line
                                  x1={padLeft}
                                  y1={toSvgY(dotHover.y)}
                                  x2={padLeft + plotW}
                                  y2={toSvgY(dotHover.y)}
                                  stroke="#38BDF8"
                                  strokeDasharray="2 2"
                                  strokeWidth="0.8"
                                />
                              </g>
                            )}

                            {/* Axis sequence captions */}
                            <text x={padLeft + plotW / 2} y={svgSize - 3} fill="#94A3B8" fontSize="7.5" textAnchor="middle" fontFamily="monospace">
                              X: {activeSeqX.id} ({dotplot.lenX} nt)
                            </text>
                            <text
                              x={9}
                              y={padTop + plotH / 2}
                              fill="#94A3B8"
                              fontSize="7.5"
                              textAnchor="middle"
                              fontFamily="monospace"
                              transform={`rotate(-90 9 ${padTop + plotH / 2})`}
                            >
                              Y: {activeSeqY.id} ({dotplot.lenY} nt)
                            </text>
                          </svg>
                        );
                      })()}

                      {/* Legend & Live Hover Crosshair Readout */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1F242D] pt-1.5 font-mono text-[10px]">
                        <div className="flex items-center gap-2.5 text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <span className="inline-block h-2 w-2 rounded-xs bg-[#2DD4BF]" />
                            Forward ({dotplot.forwardPoints.length})
                          </span>
                          {dotShowRevComp && (
                            <span className="inline-flex items-center gap-1">
                              <span className="inline-block h-2 w-2 rounded-xs bg-[#F59E0B]" />
                              RevComp ({dotplot.reversePoints.length})
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <span className="inline-block h-2 w-2 rounded-full bg-[#FB7185]" />
                            Diffs ({dotplot.diagonalMismatches.length})
                          </span>
                        </div>
                        <div data-testid="dotplot-hover-readout" className="text-sky-300 tabular-nums">
                          {dotHover
                            ? `X:${dotHover.x + 1} (${activeSeqX.sequence.slice(dotHover.x, dotHover.x + dotplot.windowSize)}) · Y:${dotHover.y + 1} (${activeSeqY.sequence.slice(dotHover.y, dotHover.y + dotplot.windowSize)})`
                            : "Hover matrix to inspect k-mer window"}
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* K-mer Frequency Analysis Chart */}
                {kmerSeqChoices.length > 0 && (
                  <section data-testid="yath-kmer-view" className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                        <Dna size={12} className="text-[#2DD4BF]" />
                        <span>K-mer Frequency Analysis Chart</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleExportKmerSvg}
                          className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] text-[#2DD4BF] hover:border-[#2DD4BF]/50"
                        >
                          <Download size={10} />
                          <span>Export SVG</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleExportKmerPng}
                          className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] text-teal-300 hover:border-teal-400/50"
                        >
                          <Download size={10} />
                          <span>Export PNG</span>
                        </button>
                      </div>
                    </div>

                    <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px]">
                        <label className="flex items-center gap-1 text-slate-400">
                          <span className="text-slate-500">Seq:</span>
                          <select
                            value={kmerSeqIdx}
                            onChange={(e) => setKmerSeqIdx(Number(e.target.value))}
                            className="rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 text-slate-200 focus:border-[#2DD4BF] focus:outline-none"
                          >
                            {kmerSeqChoices.map((s, idx) => (
                              <option key={`kmer-seq-${idx}`} value={idx}>
                                {s.id} ({s.sequence.length} nt)
                              </option>
                            ))}
                          </select>
                        </label>

                        <div className="flex items-center gap-1">
                          <span className="text-slate-500">k:</span>
                          {([2, 3, 4] as const).map((kval) => (
                            <button
                              key={kval}
                              type="button"
                              onClick={() => setKmerK(kval)}
                              className={`rounded border px-1.5 py-0.5 transition ${
                                kmerK === kval
                                  ? "border-[#2DD4BF]/60 bg-[#161A21] font-semibold text-[#2DD4BF]"
                                  : "border-[#1F242D] bg-[#101318] text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              k={kval}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Bar chart / Table representation */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <div className="overflow-auto rounded border border-[#1F242D] bg-[#07090D] p-2 max-h-48">
                          <table className="w-full border-collapse font-mono text-[10px] tabular-nums">
                            <thead>
                              <tr className="border-b border-[#1F242D] text-slate-400">
                                <th className="p-1 text-left">k-mer</th>
                                <th className="p-1 text-right">Count</th>
                                <th className="p-1 text-right">Frequency</th>
                              </tr>
                            </thead>
                            <tbody>
                              {kmerFrequencies.slice(0, 12).map((item) => (
                                <tr key={item.kmer} className="border-b border-[#1F242D]/40">
                                  <td className="p-1 text-[#2DD4BF] font-semibold">{item.kmer}</td>
                                  <td className="p-1 text-right text-slate-200">{item.count}</td>
                                  <td className="p-1 text-right text-amber-300">{(item.freq * 100).toFixed(1)}%</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* SVG Bar Chart preview */}
                        {(() => {
                          const top = kmerFrequencies.slice(0, 12);
                          const maxC = Math.max(1, ...top.map((t) => t.count));
                          return (
                            <div className="flex flex-col justify-between rounded border border-[#1F242D] bg-[#07090D] p-2.5">
                              <div className="text-[10px] font-semibold text-slate-300 mb-2">
                                Top {kmerK}-mer Distribution ({activeKmerSeq?.id})
                              </div>
                              <div className="flex items-end gap-1.5 h-32 pt-2">
                                {top.map((item) => {
                                  const hPct = Math.round((item.count / maxC) * 100);
                                  return (
                                    <div key={item.kmer} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                                      <div className="text-[8px] text-slate-400 tabular-nums">{item.count}</div>
                                      <div
                                        className="w-full rounded-t bg-[#2DD4BF] transition-all hover:bg-teal-300"
                                        style={{ height: `${Math.max(6, hPct)}%` }}
                                        title={`${item.kmer}: ${item.count} (${(item.freq * 100).toFixed(1)}%)`}
                                      />
                                      <div className="text-[8px] text-slate-300 font-mono truncate">{item.kmer}</div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </section>
                )}

                {/* 2D K-mer Frequency Distance Heatmap */}
                {kmerHeatmapMatrix && kmerHeatmapMatrix.labels.length > 0 && (
                  <section data-testid="yath-kmer-heatmap-view" className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                        <Grid2x2 size={12} className="text-[#2DD4BF]" />
                        <span>2D K-mer Frequency Distance Heatmap</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <div className="flex items-center gap-1 font-mono text-[10px]">
                          <span className="text-slate-500">k:</span>
                          {([2, 3, 4] as const).map((kval) => (
                            <button
                              key={kval}
                              type="button"
                              onClick={() => setKmerHeatmapK(kval)}
                              className={`rounded border px-1.5 py-0.5 transition ${
                                kmerHeatmapK === kval
                                  ? "border-[#2DD4BF]/60 bg-[#161A21] font-semibold text-[#2DD4BF]"
                                  : "border-[#1F242D] bg-[#101318] text-slate-400 hover:text-slate-200"
                              }`}
                            >
                              k={kval}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={handleExportKmerHeatmapSvg}
                          className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] text-[#2DD4BF] hover:border-[#2DD4BF]/50"
                        >
                          <Download size={10} />
                          <span>Export SVG</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleExportKmerHeatmapPng}
                          className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-0.5 font-mono text-[10px] text-teal-300 hover:border-teal-400/50"
                        >
                          <Download size={10} />
                          <span>Export PNG</span>
                        </button>
                      </div>
                    </div>

                    <div className="overflow-auto rounded border border-[#1F242D] bg-[#0A0D12] p-3">
                      <table className="w-full border-collapse font-mono text-[10px] tabular-nums">
                        <thead>
                          <tr className="border-b border-[#1F242D] text-slate-400">
                            <th className="p-1.5 text-left">ID</th>
                            {kmerHeatmapMatrix.labels.map((lbl) => (
                              <th key={lbl} className="p-1.5 text-right">{lbl.slice(0, 10)}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {kmerHeatmapMatrix.labels.map((lbl, rIdx) => (
                            <tr key={lbl} className="border-b border-[#1F242D]/50">
                              <td className="p-1.5 text-slate-300 font-semibold">{lbl.slice(0, 12)}</td>
                              {kmerHeatmapMatrix.values[rIdx].map((val, cIdx) => {
                                const maxV = Math.max(0.001, ...kmerHeatmapMatrix.values.flat());
                                const alpha = Math.min(0.5, (val / maxV) * 0.6);
                                return (
                                  <td
                                    key={cIdx}
                                    className="p-1.5 text-right text-slate-200 transition-colors hover:bg-[#2DD4BF]/20"
                                    style={{
                                      backgroundColor:
                                        rIdx === cIdx ? "transparent" : `rgba(45, 212, 191, ${alpha.toFixed(2)})`,
                                    }}
                                    title={`Distance between ${lbl} and ${kmerHeatmapMatrix.labels[cIdx]}: ${val}`}
                                  >
                                    {val.toFixed(3)}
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

        {domain === "uiux" && (
          <div data-testid="uiux-design-panel" className="space-y-3">
            {/* UI/UX Subtab Navigation Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F242D] pb-2 font-mono text-[10px]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="uiux-tab-canvas"
                  onClick={() => setUiuxSubTab("canvas")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition ${
                    uiuxSubTab === "canvas"
                      ? "bg-pink-500/15 font-semibold text-pink-300 ring-1 ring-pink-500/40"
                      : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
                  }`}
                >
                  <LayoutGrid size={11} />
                  <span>Preview Canvas ({canvasComponents.length})</span>
                </button>
                <button
                  type="button"
                  data-testid="uiux-tab-library"
                  onClick={() => setUiuxSubTab("library")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition ${
                    uiuxSubTab === "library"
                      ? "bg-pink-500/15 font-semibold text-pink-300 ring-1 ring-pink-500/40"
                      : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
                  }`}
                >
                  <Layers size={11} />
                  <span>Component Library ({BUILTIN_UI_LIBRARY.length})</span>
                </button>
                <button
                  type="button"
                  data-testid="uiux-tab-export"
                  onClick={() => setUiuxSubTab("export")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition ${
                    uiuxSubTab === "export"
                      ? "bg-pink-500/15 font-semibold text-pink-300 ring-1 ring-pink-500/40"
                      : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
                  }`}
                >
                  <Code size={11} />
                  <span>Tailwind &amp; HTML Export</span>
                </button>
                <button
                  type="button"
                  data-testid="uiux-tab-tokens"
                  onClick={() => setUiuxSubTab("tokens")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 transition ${
                    uiuxSubTab === "tokens"
                      ? "bg-pink-500/15 font-semibold text-pink-300 ring-1 ring-pink-500/40"
                      : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
                  }`}
                >
                  <Palette size={11} />
                  <span>Tokens &amp; WCAG Audit</span>
                </button>
              </div>

              {/* Viewport Sizing Controls */}
              <div className="flex items-center gap-1">
                {(["mobile", "tablet", "desktop"] as const).map((bp) => (
                  <button
                    key={bp}
                    type="button"
                    onClick={() => setUxBreakpoint(bp)}
                    className={`rounded border px-2 py-0.5 capitalize transition ${
                      uxBreakpoint === bp
                        ? "border-[#2DD4BF]/60 bg-[#2DD4BF]/15 font-medium text-[#2DD4BF]"
                        : "border-[#1F242D] bg-[#0A0D12] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {bp === "mobile" ? "375px" : bp === "tablet" ? "768px" : "100%"}
                  </button>
                ))}
              </div>
            </div>

            {/* TAB 1: INTERACTIVE PROTOTYPING CANVAS */}
            {uiuxSubTab === "canvas" && (
              <div data-testid="uiux-canvas-view" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Prototyping Layout Canvas
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setUiuxSubTab("library")}
                      className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 font-mono text-[10px] text-pink-300 hover:border-pink-500/50"
                    >
                      <Plus size={11} />
                      <span>Add Component</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setUiuxSubTab("export")}
                      className="inline-flex items-center gap-1 rounded bg-[#2DD4BF] px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-950 hover:bg-teal-300"
                    >
                      <Download size={11} />
                      <span>Export Tailwind</span>
                    </button>
                  </div>
                </div>

                {/* Canvas Viewport Frame */}
                <div
                  className="mx-auto rounded-xl border border-[#1F242D] bg-[#0A0D12] p-3 shadow-2xl transition-all"
                  style={{
                    maxWidth:
                      uxBreakpoint === "mobile" ? "375px" : uxBreakpoint === "tablet" ? "768px" : "100%",
                  }}
                >
                  {canvasComponents.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400 space-y-2">
                      <p>Canvas is empty. Add components from the library to start prototyping.</p>
                      <button
                        type="button"
                        onClick={() => setUiuxSubTab("library")}
                        className="rounded bg-[#2DD4BF] px-3 py-1.5 text-xs font-semibold text-slate-950"
                      >
                        Browse Component Library
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {canvasComponents.map((item, idx) => (
                        <div
                          key={item.id}
                          className="group rounded-lg border border-[#1F242D] bg-[#101318] p-2.5 space-y-2 transition hover:border-[#2DD4BF]/50"
                        >
                          {/* Component Header Toolbar */}
                          <div className="flex items-center justify-between border-b border-[#1F242D] pb-1.5 font-mono text-[10px] text-slate-400">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-pink-500/15 px-1.5 py-0.5 text-pink-300">
                                {item.kind.toUpperCase()}
                              </span>
                              <span className="font-semibold text-slate-200">{item.title}</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveCanvasComponent(idx, "up")}
                                title="Move Up"
                                className="rounded p-1 text-slate-400 hover:bg-[#161A21] hover:text-slate-200 disabled:opacity-30"
                              >
                                <ArrowUp size={11} />
                              </button>
                              <button
                                type="button"
                                disabled={idx === canvasComponents.length - 1}
                                onClick={() => handleMoveCanvasComponent(idx, "down")}
                                title="Move Down"
                                className="rounded p-1 text-slate-400 hover:bg-[#161A21] hover:text-slate-200 disabled:opacity-30"
                              >
                                <ArrowDown size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveCanvasComponent(item.id)}
                                title="Remove Component"
                                className="rounded p-1 text-slate-500 hover:bg-rose-500/20 hover:text-rose-400"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </div>

                          {/* Live Render Preview */}
                          <div className="rounded bg-[#0A0D12] p-2 text-xs">
                            {item.kind === "navbar" && (
                              <div className="flex items-center justify-between rounded border border-[#1F242D] bg-[#101318] px-3 py-2">
                                <div className="flex items-center gap-2">
                                  <div className="flex h-6 w-6 items-center justify-center rounded bg-[#2DD4BF]/15 font-mono text-[10px] font-bold text-[#2DD4BF]">
                                    AB
                                  </div>
                                  <span className="font-bold text-slate-100">{item.title}</span>
                                </div>
                                <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-400">
                                  <span>Overview</span>
                                  <span>Docs</span>
                                  <span>Yath Bio</span>
                                </div>
                                <span className="rounded bg-[#2DD4BF] px-2 py-0.5 font-semibold text-[10px] text-slate-950">
                                  {item.actionText || "Action"}
                                </span>
                              </div>
                            )}

                            {item.kind === "hero" && (
                              <div className="rounded border border-[#1F242D] bg-gradient-to-b from-[#101318] to-[#0A0D12] p-4 text-center space-y-2">
                                {item.badge && (
                                  <span className="inline-block rounded-full border border-[#2DD4BF]/40 bg-[#2DD4BF]/10 px-2 py-0.5 font-mono text-[9px] text-[#2DD4BF]">
                                    {item.badge}
                                  </span>
                                )}
                                <h3 className="text-sm font-bold text-slate-100 sm:text-base">
                                  {item.title}
                                </h3>
                                <p className="text-[11px] text-slate-400">{item.description}</p>
                                <div className="flex justify-center gap-2 pt-1">
                                  <span className="rounded bg-[#2DD4BF] px-3 py-1 font-semibold text-[11px] text-slate-950">
                                    {item.actionText || "Chak Tich"}
                                  </span>
                                  <span className="rounded border border-[#1F242D] bg-[#161A21] px-3 py-1 text-[11px] text-slate-300">
                                    Spec
                                  </span>
                                </div>
                              </div>
                            )}

                            {item.kind === "stats" && (
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                <div className="rounded border border-[#1F242D] bg-[#101318] p-2 space-y-0.5">
                                  <div className="text-[9px] text-slate-400 uppercase">Latency</div>
                                  <div className="font-mono text-sm font-bold text-[#2DD4BF]">0.82 ms</div>
                                </div>
                                <div className="rounded border border-[#1F242D] bg-[#101318] p-2 space-y-0.5">
                                  <div className="text-[9px] text-slate-400 uppercase">RSS Heap</div>
                                  <div className="font-mono text-sm font-bold text-slate-200">14.6 MB</div>
                                </div>
                                <div className="rounded border border-[#1F242D] bg-[#101318] p-2 space-y-0.5">
                                  <div className="text-[9px] text-slate-400 uppercase">Pass Rate</div>
                                  <div className="font-mono text-sm font-bold text-emerald-400">100%</div>
                                </div>
                                <div className="rounded border border-[#1F242D] bg-[#101318] p-2 space-y-0.5">
                                  <div className="text-[9px] text-slate-400 uppercase">WASM Size</div>
                                  <div className="font-mono text-sm font-bold text-sky-400">48 KB</div>
                                </div>
                              </div>
                            )}

                            {item.kind === "features" && (
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <div className="rounded border border-[#1F242D] bg-[#101318] p-2.5 space-y-1">
                                  <div className="font-mono text-[10px] font-bold text-[#2DD4BF]">01 · SSA IR</div>
                                  <div className="text-[11px] text-slate-300 font-semibold">Mid-Level IR</div>
                                  <div className="text-[10px] text-slate-400">Deterministic basic blocks and drop analysis.</div>
                                </div>
                                <div className="rounded border border-[#1F242D] bg-[#101318] p-2.5 space-y-1">
                                  <div className="font-mono text-[10px] font-bold text-[#2DD4BF]">02 · Native C99</div>
                                  <div className="text-[11px] text-slate-300 font-semibold">C Codegen</div>
                                  <div className="text-[10px] text-slate-400">Fast native binary linked to libc runtime.</div>
                                </div>
                                <div className="rounded border border-[#1F242D] bg-[#101318] p-2.5 space-y-1">
                                  <div className="font-mono text-[10px] font-bold text-[#2DD4BF]">03 · Yath Bio</div>
                                  <div className="text-[11px] text-slate-300 font-semibold">Genomics</div>
                                  <div className="text-[10px] text-slate-400">FASTA parser, dotplot, and Newick trees.</div>
                                </div>
                              </div>
                            )}

                            {item.kind === "form" && (
                              <div className="rounded border border-[#1F242D] bg-[#101318] p-3 space-y-2">
                                <div className="text-[11px] font-bold text-slate-100">{item.title}</div>
                                <div className="space-y-1.5 font-mono text-[10px]">
                                  <input
                                    readOnly
                                    value="nying_module = 'neno_kit'"
                                    className="w-full rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 text-slate-300"
                                  />
                                  <input
                                    readOnly
                                    value="nyar = '!{ler, nyis, neno}'"
                                    className="w-full rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1 text-slate-300"
                                  />
                                </div>
                                <span className="inline-block rounded bg-[#2DD4BF] px-3 py-1 font-semibold text-[10px] text-slate-950">
                                  {item.actionText || "Submit"}
                                </span>
                              </div>
                            )}

                            {item.kind === "table" && (
                              <div className="rounded border border-[#1F242D] bg-[#101318] p-2 font-mono text-[10px]">
                                <div className="flex justify-between border-b border-[#1F242D] pb-1 font-semibold text-slate-400">
                                  <span>Seq ID</span>
                                  <span>Length</span>
                                  <span>GC%</span>
                                  <span>Status</span>
                                </div>
                                <div className="flex justify-between py-1 text-slate-200">
                                  <span className="text-[#2DD4BF]">SEQ_01</span>
                                  <span>1,248 bp</span>
                                  <span>54.2%</span>
                                  <span className="text-emerald-400">Valid</span>
                                </div>
                              </div>
                            )}

                            {item.kind === "footer" && (
                              <div className="flex items-center justify-between rounded border border-[#1F242D] bg-[#101318] px-3 py-2 text-[10px] text-slate-400">
                                <span>{item.title}</span>
                                <span>{item.description}</span>
                                <span className="font-mono text-[#2DD4BF]">{item.badge || "2026"}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Quick Add Palette Footer */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Quick Add:
                  </span>
                  {BUILTIN_UI_LIBRARY.map((tmpl) => (
                    <button
                      key={tmpl.kind}
                      type="button"
                      onClick={() => handleAddCanvasComponent(tmpl)}
                      className="rounded border border-[#1F242D] bg-[#101318] px-2 py-1 font-mono text-[10px] text-slate-300 hover:border-pink-500/50 hover:text-pink-300"
                    >
                      + {tmpl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 2: BUILT-IN UI COMPONENT LIBRARY */}
            {uiuxSubTab === "library" && (
              <div data-testid="uiux-library-view" className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-200">
                    Built-in UI Component Library ({BUILTIN_UI_LIBRARY.length} templates)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Click to insert directly into the active layout canvas
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {BUILTIN_UI_LIBRARY.map((tmpl) => (
                    <div
                      key={tmpl.kind}
                      className="flex flex-col justify-between rounded-xl border border-[#1F242D] bg-[#0A0D12] p-3 space-y-2 hover:border-pink-500/40 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="rounded bg-pink-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-pink-300">
                            {tmpl.kind.toUpperCase()}
                          </span>
                          <span className="font-mono text-[9px] text-slate-500">{tmpl.variant}</span>
                        </div>
                        <h4 className="text-xs font-bold text-slate-100">{tmpl.label}</h4>
                        <p className="text-[11px] text-slate-400">{tmpl.description}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAddCanvasComponent(tmpl)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#1F242D] bg-[#161A21] py-1.5 font-mono text-[10px] font-semibold text-[#2DD4BF] hover:border-[#2DD4BF]/50 hover:bg-[#2DD4BF]/10 transition"
                      >
                        <Plus size={11} />
                        <span>Add to Layout Canvas</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: TAILWIND & HTML CODE EXPORT */}
            {uiuxSubTab === "export" && (
              <div data-testid="uiux-export-view" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#1F242D] bg-[#0A0D12] p-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="copy-tailwind-html-btn"
                      onClick={handleCopyTailwind}
                      className="inline-flex items-center gap-1.5 rounded bg-[#2DD4BF] px-3 py-1.5 font-mono text-[10px] font-bold text-slate-950 hover:bg-teal-300 transition"
                    >
                      {copiedTailwind ? <Check size={11} /> : <Copy size={11} />}
                      <span>{copiedTailwind ? "Copied HTML!" : "Copy Tailwind HTML"}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="download-tailwind-html-btn"
                      onClick={handleDownloadTailwind}
                      className="inline-flex items-center gap-1.5 rounded border border-[#1F242D] bg-[#161A21] px-3 py-1.5 font-mono text-[10px] text-slate-200 hover:border-slate-500 transition"
                    >
                      <Download size={11} />
                      <span>Download index.html</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyAbuyaSnippet}
                      className="inline-flex items-center gap-1.5 rounded border border-[#1F242D] bg-[#161A21] px-3 py-1.5 font-mono text-[10px] text-pink-300 hover:border-pink-500/50 transition"
                    >
                      {copiedAbuya ? <Check size={11} /> : <Sparkles size={11} />}
                      <span>{copiedAbuya ? "Copied Abuya!" : "Copy Abuya .aby Code"}</span>
                    </button>
                  </div>

                  <label className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                    <input
                      type="checkbox"
                      checked={exportFullDoc}
                      onChange={(e) => setExportFullDoc(e.target.checked)}
                      className="accent-[#2DD4BF]"
                    />
                    <span>Full HTML5 Document</span>
                  </label>
                </div>

                <div className="relative">
                  <pre
                    data-testid="tailwind-code-snippet"
                    className="max-h-[380px] overflow-auto rounded-xl border border-[#1F242D] bg-[#0A0D12] p-3 font-mono text-[10px] text-slate-300 leading-relaxed selection:bg-[#2DD4BF]/30 selection:text-white"
                  >
                    {generateTailwindHtml(uiux ?? null, canvasComponents, {
                      fullDocument: exportFullDoc,
                    })}
                  </pre>
                </div>

                <div className="rounded border border-[#1F242D] bg-[#101318] p-2.5 font-mono text-[10px] text-slate-400">
                  <span className="font-semibold text-slate-300">Clean Tailwind Standard:</span>{" "}
                  Semantic HTML5 tags with responsive utility classes (mobile, tablet, desktop) matching your active Dholuo UI/UX design tokens.
                </div>
              </div>
            )}

            {/* TAB 4: TOKENS & WCAG CONTRAST AUDIT */}
            {uiuxSubTab === "tokens" && (
              <div data-testid="uiux-tokens-view" className="space-y-3">
                {/* Live Interactive WCAG Contrast Sandbox */}
                <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-pink-300">
                      <Eye size={12} />
                      <span>WCAG 2.1 Live Contrast Checker</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {liveContrast.ratio}:1 ·{" "}
                      <span className={liveContrast.aa ? "text-emerald-400" : "text-rose-400"}>
                        {liveContrast.aaa ? "AAA" : liveContrast.aa ? "AA" : "FAIL"}
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                    <label className="flex items-center gap-1 text-slate-400">
                      <span>FG</span>
                      <input
                        type="color"
                        value={liveFg}
                        onChange={(e) => setLiveFg(e.target.value)}
                        className="h-5 w-6 cursor-pointer rounded border border-[#1F242D] bg-transparent"
                      />
                      <span className="text-slate-300">{liveFg}</span>
                    </label>
                    <label className="flex items-center gap-1 text-slate-400">
                      <span>BG</span>
                      <input
                        type="color"
                        value={liveBg}
                        onChange={(e) => setLiveBg(e.target.value)}
                        className="h-5 w-6 cursor-pointer rounded border border-[#1F242D] bg-transparent"
                      />
                      <span className="text-slate-300">{liveBg}</span>
                    </label>
                    <div
                      className="ml-auto rounded border border-[#1F242D] px-2 py-0.5 font-sans text-[11px] font-medium"
                      style={{ color: liveFg, backgroundColor: liveBg }}
                    >
                      Abuya Preview Aa
                    </div>
                  </div>
                </div>

                {!uiux ||
                (uiux.tokens.length === 0 &&
                  uiux.typographyScale.length === 0 &&
                  uiux.layouts.length === 0 &&
                  uiux.components.length === 0 &&
                  uiux.audits.length === 0 &&
                  uiux.flows.length === 0) ? (
                  <div className="rounded border border-dashed border-[#1F242D] bg-[#0A0D12] p-4 font-mono text-[11px] text-slate-400">
                    Open and run <span className="text-pink-300">examples/neno_ui_ux.aby</span> or call{" "}
                    <span className="text-pink-300">ui_rangi_kit(...)</span>,{" "}
                    <span className="text-pink-300">ui_type_scale(...)</span>,{" "}
                    <span className="text-pink-300">ui_grid(...)</span>,{" "}
                    <span className="text-pink-300">ui_component(...)</span>, and{" "}
                    <span className="text-pink-300">ui_flow(...)</span> to inspect live UI/UX design tokens, contrast audits, typography, and flows.
                  </div>
                ) : (
                  <>
                    {/* Design System Summary & A11y Score */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#1F242D] bg-[#0A0D12] px-3 py-2 font-mono text-[11px]">
                      <span className="text-slate-200">
                        A11y Score:{" "}
                        <strong className={(uiux.a11yScore ?? 100) >= 80 ? "text-emerald-400" : "text-amber-300"}>
                          {uiux.a11yScore ?? 100}/100
                        </strong>
                      </span>
                      <div className="flex gap-2 text-[10px] text-slate-400">
                        <span>Tokens: {uiux.tokens.length}</span>
                        <span>Grids: {uiux.layouts.length}</span>
                        <span>Components: {uiux.components.length}</span>
                        <span>Flows: {uiux.flows.length}</span>
                      </div>
                    </div>

                    {/* Color & Spacing Tokens */}
                    {uiux.tokens.length > 0 && (
                      <section className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                          <Palette size={12} className="text-pink-300" />
                          <span>Design Tokens ({uiux.tokens.length})</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {uiux.tokens.map((tok, i) => (
                            <div
                              key={i}
                              className="flex items-center justify-between gap-2 rounded border border-[#1F242D] bg-[#0A0D12] px-2 py-1.5 font-mono text-[10px]"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                {tok.category === "color" ? (
                                  <span
                                    className="inline-block h-3.5 w-3.5 shrink-0 rounded border border-white/20"
                                    style={{ backgroundColor: tok.value }}
                                  />
                                ) : (
                                  <span className="rounded bg-[#161A21] px-1 text-[9px] text-slate-400">
                                    {tok.category}
                                  </span>
                                )}
                                <span className="truncate text-slate-200">{tok.name}</span>
                              </div>
                              <span className="shrink-0 text-slate-400">{tok.value}</span>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* WCAG Contrast Audits */}
                    {uiux.audits.length > 0 && (
                      <section className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                          <Eye size={12} className="text-emerald-400" />
                          <span>Accessibility Contrast Audit</span>
                        </div>
                        <div className="space-y-1">
                          {uiux.audits.map((a, i) => (
                            <div
                              key={i}
                              className="flex items-center justify-between gap-2 rounded border border-[#1F242D] bg-[#0A0D12] px-2.5 py-1.5 text-[10px]"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className="rounded border border-white/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold"
                                  style={{ color: a.fg, backgroundColor: a.bg }}
                                >
                                  Aa
                                </span>
                                <div>
                                  <div className="font-mono text-slate-200">{a.pair}</div>
                                  <div className="text-[9px] text-slate-400">{a.recommendation}</div>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1 font-mono">
                                <span className="text-slate-200">{a.ratio}:1</span>
                                <span
                                  className={`rounded px-1 py-0.5 text-[9px] ${
                                    a.wcagAAA
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : a.wcagAA
                                        ? "bg-sky-500/20 text-sky-300"
                                        : "bg-rose-500/20 text-rose-300"
                                  }`}
                                >
                                  {a.wcagAAA ? "AAA" : a.wcagAA ? "AA" : "FAIL"}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Modular Typography Scale */}
                    {uiux.typographyScale.length > 0 && (
                      <section className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                          <Type size={12} className="text-sky-300" />
                          <span>Typography Hierarchy</span>
                        </div>
                        <div className="space-y-1 rounded border border-[#1F242D] bg-[#0A0D12] p-2.5">
                          {uiux.typographyScale.map((lv, i) => (
                            <div key={i} className="flex items-baseline justify-between gap-2 border-b border-[#161A21] pb-1 last:border-b-0 last:pb-0">
                              <span
                                className="truncate text-slate-100"
                                style={{
                                  fontSize: `${Math.min(24, Math.max(10, lv.sizePx * 0.72))}px`,
                                  fontWeight: lv.weight,
                                }}
                              >
                                {lv.role.toUpperCase()} · Abuya UI
                              </span>
                              <span className="shrink-0 font-mono text-[9px] text-slate-400">
                                {lv.sizePx}px / lh {lv.lineHeight}
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* User Experience Navigation Flows */}
                    {uiux.flows.length > 0 && (
                      <section className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                          <GitCommitHorizontal size={12} className="text-[#2DD4BF]" />
                          <span>UX Interaction Flows ({uiux.flows.length})</span>
                        </div>
                        <div className="space-y-1">
                          {uiux.flows.map((fl, fi) => (
                            <div
                              key={fi}
                              className="flex flex-wrap items-center gap-1.5 rounded border border-[#1F242D] bg-[#0A0D12] px-2.5 py-1.5 font-mono text-[10px]"
                            >
                              <span className="rounded bg-[#161A21] px-1.5 py-0.5 text-slate-200">{fl.fromScreen}</span>
                              <span className="text-slate-500">--[{fl.trigger} · {fl.transition}]--&gt;</span>
                              <span className="rounded bg-[#2DD4BF]/15 px-1.5 py-0.5 text-[#2DD4BF]">{fl.toScreen}</span>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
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
