export type AstNodeCategory =
  | "program"
  | "declaration"
  | "statement"
  | "expression"
  | "pattern"
  | "type"
  | "literal";

export interface AstVisualNode {
  id: string;
  kind: string;
  label: string;
  detail?: string;
  category: AstNodeCategory;
  span?: { line: number; col: number };
  badges?: string[];
  children: AstVisualNode[];
}

export interface AstVisualStats {
  totalNodes: number;
  maxDepth: number;
  declarations: number;
  statements: number;
  expressions: number;
  patterns: number;
  literals: number;
}

export interface AstVisualTree {
  languageMode: "aby" | "abu";
  root: AstVisualNode;
  stats: AstVisualStats;
}

export interface AstVisualizationPayload {
  ok: boolean;
  mode: "aby" | "abu";
  error?: string;
  tree?: AstVisualTree;
  json?: string;
  ascii?: string;
  svg?: string;
  dot?: string;
}

export type PipelineAstDownloadFormat = "json" | "svg";

export interface AstDownloadArtifact {
  format: PipelineAstDownloadFormat;
  filename: string;
  mimeType: string;
  content: string;
  byteLength: number;
}

function sanitizeBaseName(rawName?: string): string {
  const base = (rawName ?? "abuya-ast")
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "abuya-ast";
}

export function normalizeSvgForExport(rawSvg: string): string {
  const trimmed = rawSvg.trim();
  if (!trimmed.startsWith("<svg")) {
    throw new Error("AST SVG visualization is unavailable.");
  }
  if (trimmed.startsWith("<?xml")) {
    return trimmed;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${trimmed}\n`;
}

export function serializeAstPayloadForJsonExport(payload: AstVisualizationPayload, title?: string): string {
  if (payload.json && payload.json.trim().length > 0) {
    return payload.json.endsWith("\n") ? payload.json : `${payload.json}\n`;
  }
  if (!payload.tree) {
    throw new Error("AST tree data is unavailable for JSON export.");
  }
  const structured = {
    schema: "abuya.ast.v1",
    ...(title ? { title } : {}),
    exportedAt: new Date().toISOString(),
    languageMode: payload.tree.languageMode,
    stats: payload.tree.stats,
    root: payload.tree.root,
  };
  return `${JSON.stringify(structured, null, 2)}\n`;
}

/**
 * Builds a deterministic JSON or SVG export artifact from an AST visualization payload.
 */
export function buildAstDownloadArtifact(
  payload: AstVisualizationPayload,
  format: PipelineAstDownloadFormat,
  sourceName?: string,
): AstDownloadArtifact {
  const prefix = sanitizeBaseName(sourceName);
  const filename = `${prefix}-ast.${format}`;

  if (format === "json") {
    const content = serializeAstPayloadForJsonExport(payload, sourceName);
    return {
      format,
      filename,
      mimeType: "application/json;charset=utf-8",
      content,
      byteLength: new TextEncoder().encode(content).byteLength,
    };
  }

  if (!payload.svg) {
    throw new Error("AST SVG diagram is unavailable for SVG export.");
  }
  const content = normalizeSvgForExport(payload.svg);
  return {
    format,
    filename,
    mimeType: "image/svg+xml;charset=utf-8",
    content,
    byteLength: new TextEncoder().encode(content).byteLength,
  };
}

/**
 * Triggers a clean browser file download using Blob + ObjectURL without window.open/alert.
 */
export function triggerAstFileDownload(artifact: AstDownloadArtifact): void {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    throw new Error("Browser download API is unavailable in this environment.");
  }
  const blob = new Blob([artifact.content], { type: artifact.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = artifact.filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/**
 * Pipeline Inspector export utility: downloads the active AST visualization as JSON or SVG.
 */
export function exportPipelineAstVisualization(
  payload: AstVisualizationPayload,
  format: PipelineAstDownloadFormat,
  sourceName?: string,
): AstDownloadArtifact {
  const artifact = buildAstDownloadArtifact(payload, format, sourceName);
  triggerAstFileDownload(artifact);
  return artifact;
}
