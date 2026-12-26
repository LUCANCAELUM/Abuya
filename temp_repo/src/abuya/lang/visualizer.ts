import fs from "node:fs";
import path from "node:path";
import { computeDominance, type DominanceInfo } from "./dominance.js";
import type { AbuyaSsaBlock, AbuyaSsaFunction, AbuyaSsaModule, AbuyaSsaPhi } from "./ssa.js";

export interface SsaVisualNode {
  id: string;
  label: string;
  isEntry: boolean;
  preds: string[];
  succs: string[];
  idom: string | null;
  dominanceFrontier: string[];
  domDepth: number;
  domChildren: string[];
  phis: Array<{
    dest: string;
    variable: string;
    incoming: Array<{ block: string; value: string }>;
  }>;
  instructions: Array<{
    dest?: string;
    op: string;
    details: string;
  }>;
  terminator?: string;
}

export interface SsaVisualEdge {
  from: string;
  to: string;
  kind: "flow" | "branch_then" | "branch_else" | "loop_back" | "dom_tree";
  label?: string;
}

export interface SsaVisualGraph {
  functionName: string;
  entryBlock: string;
  nodes: SsaVisualNode[];
  edges: SsaVisualEdge[];
  domEdges: Array<{ from: string; to: string }>;
  stats: {
    blocks: number;
    phis: number;
    instructions: number;
    maxDomDepth: number;
  };
}

export interface SsaVisualizerOptions {
  showDomTree?: boolean;
  highlightPhis?: boolean;
  width?: number;
  height?: number;
}

function formatInstructionDetails(inst: any): { dest?: string; op: string; details: string } {
  const dest = inst.dest;
  const op = inst.op;
  switch (inst.op) {
    case "ConstInt":
      return { dest, op, details: `${inst.value}n` };
    case "ConstFloat":
      return { dest, op, details: `${inst.value}` };
    case "ConstBool":
      return { dest, op, details: `${inst.value ? "true" : "false"}` };
    case "ConstStr":
      return { dest, op, details: JSON.stringify(inst.value) };
    case "Copy":
    case "Move":
      return { dest, op, details: inst.src };
    case "Borrow":
      return { dest, op, details: `${inst.mode ?? "&"} ${inst.src}` };
    case "Drop":
      return { op, details: inst.target };
    case "BinOp":
      return { dest, op, details: `${inst.left} ${inst.binOp} ${inst.right}` };
    case "UnaryOp":
      return { dest, op, details: `${inst.unaryOp} ${inst.src}` };
    case "MakeArray":
      return { dest, op, details: `[${inst.items.join(", ")}]` };
    case "MakeAdt":
      return { dest, op, details: `${inst.tag}(${inst.payload})` };
    case "ExtractAdt":
      return { dest, op, details: `${inst.src}[${inst.index}]` };
    case "MatchTag":
      return { dest, op, details: `${inst.src} is ${inst.tag}` };
    case "Call":
      return { dest, op, details: `${inst.callee}(${inst.args.join(", ")})` };
    case "Yield":
      return { op, details: inst.src };
    case "Print":
      return { op, details: inst.args.join(", ") };
    case "Jump":
      return { op, details: `-> ${inst.targetBb}` };
    case "Branch":
      return { op, details: `if ${inst.cond} then ${inst.thenBb} else ${inst.elseBb}` };
    case "Return":
      return { op, details: inst.src ? `dok ${inst.src}` : "void" };
    default:
      return { dest, op, details: "" };
  }
}

/**
 * Builds a structured visual graph representation of an SSA function with
 * dominance frontiers and phi insertions annotated.
 */
export function buildSsaVisualGraph(fn: AbuyaSsaFunction): SsaVisualGraph {
  const dom = computeDominance(fn.blocks);
  const nodes: SsaVisualNode[] = [];
  const edges: SsaVisualEdge[] = [];
  const domEdges: Array<{ from: string; to: string }> = [];

  let totalPhis = 0;
  let totalInstructions = 0;
  let maxDomDepth = 0;

  for (const block of fn.blocks) {
    const isEntry = block.label === dom.entry;
    const blockIdom = dom.idom.get(block.label) ?? null;
    const df = Array.from(dom.dominanceFrontier.get(block.label) ?? []).sort();
    const domDepth = dom.domDepth.get(block.label) ?? 0;
    const domChildren = dom.domTree.get(block.label) ?? [];
    if (domDepth > maxDomDepth) maxDomDepth = domDepth;

    if (blockIdom) {
      domEdges.push({ from: blockIdom, to: block.label });
    }

    totalPhis += block.phis.length;
    totalInstructions += block.instructions.length;

    let terminator: string | undefined;
    const instList = block.instructions.map((inst) => {
      if (inst.op === "Jump" || inst.op === "Branch" || inst.op === "Return") {
        terminator = inst.op;
      }
      return formatInstructionDetails(inst);
    });

    nodes.push({
      id: block.label,
      label: block.label,
      isEntry,
      preds: block.preds,
      succs: block.succs,
      idom: blockIdom,
      dominanceFrontier: df,
      domDepth,
      domChildren,
      phis: block.phis.map((p) => ({
        dest: p.dest,
        variable: p.variable,
        incoming: p.incoming,
      })),
      instructions: instList,
      terminator,
    });

    // Detect branch and loop back edges
    for (const succ of block.succs) {
      const isLoopBack = dom.dominates(succ, block.label);
      let kind: SsaVisualEdge["kind"] = "flow";
      let label: string | undefined;

      const lastInst = block.instructions[block.instructions.length - 1];
      if (lastInst && lastInst.op === "Branch") {
        if (succ === lastInst.thenBb) {
          kind = "branch_then";
          label = "true";
        } else if (succ === lastInst.elseBb) {
          kind = "branch_else";
          label = "false";
        }
      }
      if (isLoopBack) {
        kind = "loop_back";
        label = label ? `${label} (loop)` : "backedge";
      }

      edges.push({
        from: block.label,
        to: succ,
        kind,
        label,
      });
    }
  }

  return {
    functionName: fn.name,
    entryBlock: dom.entry,
    nodes,
    edges,
    domEdges,
    stats: {
      blocks: nodes.length,
      phis: totalPhis,
      instructions: totalInstructions,
      maxDomDepth,
    },
  };
}

/**
 * Renders an SSA function control-flow graph as an interactive/embeddable SVG.
 */
export function renderSsaGraphSvg(
  input: SsaVisualGraph | AbuyaSsaFunction,
  options: SsaVisualizerOptions = {},
): string {
  const graph = "stats" in input ? input : buildSsaVisualGraph(input);
  const showDom = options.showDomTree ?? false;

  const nodeWidth = 280;
  const colGap = 60;
  const rowGap = 70;

  // Compute block positions using dominance depth for columns & sequence for rows
  const depthGroups = new Map<number, SsaVisualNode[]>();
  for (const n of graph.nodes) {
    const list = depthGroups.get(n.domDepth) ?? [];
    list.push(n);
    depthGroups.set(n.domDepth, list);
  }

  const nodePositions = new Map<string, { x: number; y: number; width: number; height: number }>();
  let currentX = 40;
  let maxGraphY = 400;

  const sortedDepths = Array.from(depthGroups.keys()).sort((a, b) => a - b);
  for (const d of sortedDepths) {
    const group = depthGroups.get(d) ?? [];
    let currentY = 70;
    for (const n of group) {
      const headerH = 34;
      const phisH = n.phis.length * 22;
      const instsH = Math.min(n.instructions.length, 12) * 18;
      const footerH = 26;
      const height = Math.max(90, headerH + phisH + instsH + footerH + 12);

      nodePositions.set(n.id, {
        x: currentX,
        y: currentY,
        width: nodeWidth,
        height,
      });

      currentY += height + rowGap;
      if (currentY > maxGraphY) maxGraphY = currentY;
    }
    currentX += nodeWidth + colGap;
  }

  const svgWidth = Math.max(options.width ?? 960, currentX + 60);
  const svgHeight = Math.max(options.height ?? 600, maxGraphY + 60);

  // SVG Header & Defs (markers for arrows)
  const defs = `
    <defs>
      <marker id="arrow-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
      </marker>
      <marker id="arrow-then" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
      </marker>
      <marker id="arrow-else" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
      </marker>
      <marker id="arrow-loop" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#a855f7" />
      </marker>
      <marker id="arrow-dom" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
      </marker>
      <filter id="card-shadow" x="-5%" y="-5%" width="110%" height="115%">
        <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.45" />
      </filter>
    </defs>
  `;

  // Draw Edges
  const edgeSvgLines: string[] = [];
  for (const edge of graph.edges) {
    const src = nodePositions.get(edge.from);
    const dst = nodePositions.get(edge.to);
    if (!src || !dst) continue;

    const startX = src.x + src.width;
    const startY = src.y + src.height / 2;
    const endX = dst.x;
    const endY = dst.y + dst.height / 2;

    let stroke = "#38bdf8";
    let marker = "url(#arrow-flow)";
    let dash = "";

    if (edge.kind === "branch_then") {
      stroke = "#10b981";
      marker = "url(#arrow-then)";
    } else if (edge.kind === "branch_else") {
      stroke = "#f43f5e";
      marker = "url(#arrow-else)";
    } else if (edge.kind === "loop_back") {
      stroke = "#a855f7";
      marker = "url(#arrow-loop)";
      dash = 'stroke-dasharray="4,4"';
    }

    // Bezier curve
    const dx = Math.abs(endX - startX) * 0.5 + 20;
    let pathD = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;
    if (edge.kind === "loop_back" && endX <= startX) {
      // Loop backward around the bottom or top
      const midY = Math.max(src.y + src.height, dst.y + dst.height) + 30;
      pathD = `M ${src.x + src.width / 2} ${src.y + src.height} C ${src.x + src.width / 2} ${midY}, ${dst.x + dst.width / 2} ${midY}, ${dst.x + dst.width / 2} ${dst.y + dst.height}`;
    }

    edgeSvgLines.push(
      `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="2" ${dash} marker-end="${marker}" opacity="0.85" />`,
    );

    if (edge.label) {
      const midX = (startX + endX) / 2;
      const midY = (startY + endY) / 2 - 8;
      edgeSvgLines.push(
        `<text x="${midX}" y="${midY}" fill="${stroke}" font-size="11" font-family="monospace" text-anchor="middle" font-weight="bold">${edge.label}</text>`,
      );
    }
  }

  // Draw Dominator Tree edges if requested
  if (showDom) {
    for (const de of graph.domEdges) {
      const src = nodePositions.get(de.from);
      const dst = nodePositions.get(de.to);
      if (!src || !dst) continue;
      const x1 = src.x + src.width / 2;
      const y1 = src.y + src.height;
      const x2 = dst.x + dst.width / 2;
      const y2 = dst.y;
      edgeSvgLines.push(
        `<path d="M ${x1} ${y1} Q ${x1} ${(y1 + y2) / 2}, ${x2} ${y2}" fill="none" stroke="#818cf8" stroke-width="1.5" stroke-dasharray="2,3" marker-end="url(#arrow-dom)" opacity="0.6" />`,
      );
    }
  }

  // Draw Nodes
  const nodeSvgLines: string[] = [];
  for (const n of graph.nodes) {
    const pos = nodePositions.get(n.id);
    if (!pos) continue;

    const borderColor = n.isEntry ? "#38bdf8" : n.phis.length > 0 ? "#f59e0b" : "#475569";
    const headerBg = n.isEntry ? "#0c4a6e" : n.phis.length > 0 ? "#78350f" : "#1e293b";

    let blockContent = `
      <g class="ssa-block" data-block="${n.id}">
        <!-- Card Background -->
        <rect x="${pos.x}" y="${pos.y}" width="${pos.width}" height="${pos.height}" rx="8" fill="#0f172a" stroke="${borderColor}" stroke-width="1.5" filter="url(#card-shadow)" />
        
        <!-- Header -->
        <path d="M ${pos.x} ${pos.y + 8} Q ${pos.x} ${pos.y} ${pos.x + 8} ${pos.y} L ${pos.x + pos.width - 8} ${pos.y} Q ${pos.x + pos.width} ${pos.y} ${pos.x + pos.width} ${pos.y + 8} L ${pos.x + pos.width} ${pos.y + 30} L ${pos.x} ${pos.y + 30} Z" fill="${headerBg}" />
        <text x="${pos.x + 10}" y="${pos.y + 20}" fill="#f8fafc" font-family="monospace" font-size="12" font-weight="bold">${n.id}</text>
        <text x="${pos.x + pos.width - 10}" y="${pos.y + 20}" fill="#94a3b8" font-family="monospace" font-size="10" text-anchor="end">idom:${n.idom ?? "none"}</text>
    `;

    let textY = pos.y + 44;

    // Phis section
    if (n.phis.length > 0) {
      for (const p of n.phis) {
        const pairs = p.incoming.map((inc) => `${inc.block}:${inc.value}`).join(", ");
        blockContent += `
          <rect x="${pos.x + 6}" y="${textY - 11}" width="${pos.width - 12}" height="18" rx="3" fill="#451a03" opacity="0.6" />
          <text x="${pos.x + 10}" y="${textY + 2}" fill="#fbbf24" font-family="monospace" font-size="10" font-weight="bold">φ ${p.dest} = [${pairs}]</text>
        `;
        textY += 20;
      }
    }

    // Instructions
    const maxInsts = 10;
    const shown = n.instructions.slice(0, maxInsts);
    for (const inst of shown) {
      const isTerm = inst.op === "Jump" || inst.op === "Branch" || inst.op === "Return";
      const opColor = isTerm ? "#c084fc" : "#38bdf8";
      const lhs = inst.dest ? `<tspan fill="#e2e8f0">${inst.dest}</tspan> <tspan fill="#64748b">=</tspan> ` : "";
      blockContent += `
        <text x="${pos.x + 10}" y="${textY + 2}" font-family="monospace" font-size="10">
          ${lhs}<tspan fill="${opColor}" font-weight="600">${inst.op}</tspan> <tspan fill="#94a3b8">${escapeXml(inst.details)}</tspan>
        </text>
      `;
      textY += 17;
    }
    if (n.instructions.length > maxInsts) {
      blockContent += `
        <text x="${pos.x + 10}" y="${textY + 2}" fill="#64748b" font-family="monospace" font-size="9">... +${n.instructions.length - maxInsts} more instrs</text>
      `;
      textY += 15;
    }

    // Footer with Dominance Frontier info
    const dfText = n.dominanceFrontier.length > 0 ? `{${n.dominanceFrontier.join(", ")}}` : "∅";
    blockContent += `
        <line x1="${pos.x + 6}" y1="${pos.y + pos.height - 20}" x2="${pos.x + pos.width - 6}" y2="${pos.y + pos.height - 20}" stroke="#334155" stroke-width="0.8" />
        <text x="${pos.x + 10}" y="${pos.y + pos.height - 7}" fill="#94a3b8" font-family="monospace" font-size="9">DF: <tspan fill="#a78bfa">${dfText}</tspan></text>
        <text x="${pos.x + pos.width - 10}" y="${pos.y + pos.height - 7}" fill="#64748b" font-family="monospace" font-size="9" text-anchor="end">depth:${n.domDepth}</text>
      </g>
    `;

    nodeSvgLines.push(blockContent);
  }

  // Summary header
  const title = `
    <text x="40" y="32" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="16" font-weight="bold">ABUYA SSA Control-Flow Graph · fn ${graph.functionName}</text>
    <text x="40" y="48" fill="#64748b" font-family="monospace" font-size="11">Blocks: ${graph.stats.blocks} | Φ-nodes: ${graph.stats.phis} | Instructions: ${graph.stats.instructions} | Dominance Tree Depth: ${graph.stats.maxDomDepth}</text>
  `;

  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}" width="${svgWidth}" height="${svgHeight}" style="background-color: #020617; border-radius: 8px;">
  ${defs}
  ${title}
  <g class="edges">${edgeSvgLines.join("\n")}</g>
  <g class="nodes">${nodeSvgLines.join("\n")}</g>
</svg>
  `.trim();
}

export interface SsaDotExportOptions {
  title?: string;
  showDomTree?: boolean;
  highlightPhis?: boolean;
}

export interface SsaDotFileExportResult {
  path: string;
  dot: string;
  bytesWritten: number;
  functions: number;
  blocks: number;
  phis: number;
}

function sanitizeDotId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_]/g, "_");
}

/**
 * Generates Graphviz DOT representation of SSA functions, with basic blocks,
 * phi nodes, dominance frontiers, and flow edges.
 */
export function renderSsaGraphDot(
  input: AbuyaSsaFunction | AbuyaSsaModule,
  options: SsaDotExportOptions = {},
): string {
  const fns: AbuyaSsaFunction[] = "functions" in input ? input.functions : [input];
  const highlightPhis = options.highlightPhis ?? true;
  const showDomTree = options.showDomTree ?? false;
  const graphLabel = options.title
    ? `  labelloc="t"; label="${escapeXml(options.title)}"; fontcolor="#f8fafc"; fontsize=13;\n`
    : "";

  const lines: string[] = [
    "digraph AbuyaSSA {",
    '  graph [rankdir=TB, bgcolor="#020617", fontname="monospace", pad="0.4", nodesep="0.5", ranksep="0.6"];',
    ...(graphLabel ? [graphLabel.trimEnd()] : []),
    '  node [shape=none, fontname="monospace", fontsize=10, fontcolor="#e2e8f0"];',
    '  edge [fontname="monospace", fontsize=9, fontcolor="#94a3b8", color="#38bdf8"];',
  ];

  fns.forEach((fn, fnIdx) => {
    const graph = buildSsaVisualGraph(fn);
    const fnPrefix = `fn${fnIdx}_${sanitizeDotId(fn.name)}`;
    const nodeId = (blockId: string) => `node_${fnPrefix}_${sanitizeDotId(blockId)}`;

    lines.push(`\n  subgraph cluster_${fnPrefix} {`);
    lines.push(`    label = "fn ${fn.name}(${fn.params.join(", ")}) [${graph.stats.blocks} blocks, ${graph.stats.phis} phis]";`);
    lines.push('    color = "#334155"; fontcolor = "#f8fafc"; style = "rounded";\n');

    for (const n of graph.nodes) {
      const hasPhis = n.phis.length > 0;
      const headerBg = n.isEntry ? "#0c4a6e" : hasPhis && highlightPhis ? "#78350f" : "#1e293b";
      const tableColor = hasPhis && highlightPhis ? "#f59e0b" : n.isEntry ? "#38bdf8" : "#475569";
      const dfText = n.dominanceFrontier.length > 0 ? `{${n.dominanceFrontier.join(", ")}}` : "∅";
      const idomText = n.idom ?? "none";
      const phiBadge = hasPhis ? ` <font color="#fbbf24">[φ×${n.phis.length}]</font>` : "";

      const phiRows = n.phis
        .map(
          (p) =>
            `<tr><td align="left" bgcolor="#451a03"><font color="#fbbf24"><b>φ ${escapeXml(p.dest)} = phi ${escapeXml(p.variable)} [${p.incoming.map((i) => `${escapeXml(i.block)}:${escapeXml(i.value)}`).join(", ")}]</b></font></td></tr>`,
        )
        .join("");

      const instRows = n.instructions
        .slice(0, 20)
        .map((i) => {
          const lhs = i.dest ? `${i.dest} = ` : "";
          return `<tr><td align="left"><font color="#94a3b8">${escapeXml(lhs + i.op + (i.details ? " " + i.details : ""))}</font></td></tr>`;
        })
        .join("");

      lines.push(
        `    ${nodeId(n.id)} [label=<<table border="1" cellborder="0" cellspacing="0" cellpadding="4" bgcolor="#0f172a" color="${tableColor}">`,
      );
      lines.push(
        `      <tr><td bgcolor="${headerBg}" align="center"><font color="#f8fafc"><b>${escapeXml(n.id)}</b></font>${phiBadge} <font color="#94a3b8">(idom: ${escapeXml(idomText)})</font></td></tr>`,
      );
      if (phiRows) lines.push(phiRows);
      if (instRows) lines.push(instRows);
      lines.push(
        `      <tr><td bgcolor="#0b1120" align="left"><font color="#64748b" point-size="8">DF: ${escapeXml(dfText)} | depth: ${n.domDepth}</font></td></tr>`,
      );
      lines.push("    </table>>];");
    }

    for (const e of graph.edges) {
      const edgeColor =
        e.kind === "branch_then"
          ? "#10b981"
          : e.kind === "branch_else"
            ? "#f43f5e"
            : e.kind === "loop_back"
              ? "#a855f7"
              : "#38bdf8";
      const style = e.kind === "loop_back" ? 'style="dashed", ' : "";
      const label = e.label ? `label="${escapeXml(e.label)}", ` : "";
      lines.push(`    ${nodeId(e.from)} -> ${nodeId(e.to)} [${label}${style}color="${edgeColor}"];`);
    }

    if (showDomTree) {
      for (const de of graph.domEdges) {
        lines.push(
          `    ${nodeId(de.from)} -> ${nodeId(de.to)} [label="idom", style="dotted", color="#818cf8", constraint="false"];`,
        );
      }
    }

    lines.push("  }");
  });

  lines.push("}");
  return lines.join("\n");
}

/**
 * Exports an SSA function or module as a formatted Graphviz DOT string for debugging.
 */
export function exportSsaToDot(
  input: AbuyaSsaFunction | AbuyaSsaModule,
  options: SsaDotExportOptions = {},
): string {
  return renderSsaGraphDot(input, options);
}

/**
 * Exports the current SSA IR as a Graphviz DOT (.dot) file on disk,
 * visualizing the control-flow graph and phi-node placement.
 */
export function exportSsaToDotFile(
  input: AbuyaSsaFunction | AbuyaSsaModule,
  outputPath: string,
  options: SsaDotExportOptions = {},
): SsaDotFileExportResult {
  const fns: AbuyaSsaFunction[] = "functions" in input ? input.functions : [input];
  const dot = renderSsaGraphDot(input, options);
  const resolvedPath = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  fs.writeFileSync(resolvedPath, dot + "\n", "utf8");

  let blocks = 0;
  let phis = 0;
  for (const fn of fns) {
    blocks += fn.blocks.length;
    for (const b of fn.blocks) phis += b.phis.length;
  }

  return {
    path: resolvedPath,
    dot,
    bytesWritten: Buffer.byteLength(dot + "\n", "utf8"),
    functions: fns.length,
    blocks,
    phis,
  };
}

/**
 * Formats an ASCII / Box-drawing graph of basic blocks, phis, and dominance frontiers.
 */
export function renderSsaGraphAscii(input: AbuyaSsaFunction | AbuyaSsaModule): string {
  const fns: AbuyaSsaFunction[] = "functions" in input ? input.functions : [input];
  const out: string[] = [];

  for (const fn of fns) {
    const graph = buildSsaVisualGraph(fn);
    out.push(`================================================================================`);
    out.push(` SSA CONTROL-FLOW GRAPH: fn ${fn.name}()`);
    out.push(` Blocks: ${graph.stats.blocks} | Phi-Nodes: ${graph.stats.phis} | Instructions: ${graph.stats.instructions}`);
    out.push(`================================================================================`);

    for (const n of graph.nodes) {
      const idom = n.idom ?? "none";
      const df = n.dominanceFrontier.length > 0 ? `{${n.dominanceFrontier.join(", ")}}` : "∅";
      const preds = n.preds.length > 0 ? n.preds.join(", ") : "none";
      const succs = n.succs.length > 0 ? n.succs.join(", ") : "none";

      out.push(`\n┌── [Block: ${n.id}] ──────────────────────────────────────────────────────────┐`);
      out.push(`│ idom: ${idom.padEnd(12)} │ DF: ${df.padEnd(18)} │ depth: ${String(n.domDepth).padEnd(4)} │`);
      out.push(`│ preds: ${preds.padEnd(30)} │ succs: ${succs.padEnd(16)} │`);
      out.push(`├──────────────────────────────────────────────────────────────────────────────┤`);

      if (n.phis.length > 0) {
        out.push(`│ [Φ-NODES INSERTED (${n.phis.length})]`);
        for (const p of n.phis) {
          const pairs = p.incoming.map((i) => `[${i.block}: ${i.value}]`).join(", ");
          out.push(`│   φ ${p.dest} = ${p.variable} ${pairs}`);
        }
      }

      if (n.instructions.length > 0) {
        out.push(`│ [INSTRUCTIONS (${n.instructions.length})]`);
        for (const inst of n.instructions) {
          const lhs = inst.dest ? `${inst.dest} = ` : "    ";
          out.push(`│   ${lhs.padEnd(14)} ${inst.op.padEnd(12)} ${inst.details}`);
        }
      }

      out.push(`└──────────────────────────────────────────────────────────────────────────────┘`);
    }
  }

  return out.join("\n");
}

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
