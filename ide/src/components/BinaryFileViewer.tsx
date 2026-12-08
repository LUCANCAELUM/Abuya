import React, { useEffect, useMemo, useState } from "react";
import {
  Archive,
  Binary,
  CheckCircle2,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import type { FileTreeNode, OpenBuffer, ZipInspectResult } from "../types";

interface BinaryFileViewerProps {
  buffer: OpenBuffer;
  onTreeUpdated: (tree: FileTreeNode[]) => void;
  onOpenExtractedFile: (relPath: string) => void;
  onRevealFolder?: (folderPath: string) => void;
  onNotice?: (msg: string) => void;
}

interface EntryPreviewPayload {
  name: string;
  isBinary: boolean;
  mimeType: string;
  sizeBytes: number;
  content: string;
  truncated?: boolean;
  base64Preview?: string;
}

function formatBytes(bytes: number | undefined): string {
  const b = bytes ?? 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function decodeBase64Bytes(base64: string | undefined): Uint8Array {
  if (!base64) return new Uint8Array(0);
  try {
    const raw = window.atob(base64);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      arr[i] = raw.charCodeAt(i);
    }
    return arr;
  } catch {
    return new Uint8Array(0);
  }
}

interface HexRow {
  offset: string;
  leftHex: string;
  rightHex: string;
  ascii: string;
}

function buildHexRows(bytes: Uint8Array, maxRows = 512): { rows: HexRow[]; truncatedRows: boolean } {
  const totalRows = Math.ceil(bytes.length / 16);
  const limit = Math.min(totalRows, maxRows);
  const rows: HexRow[] = [];

  for (let r = 0; r < limit; r++) {
    const base = r * 16;
    const offset = base.toString(16).padStart(8, "0").toUpperCase();
    const leftParts: string[] = [];
    const rightParts: string[] = [];
    let ascii = "";

    for (let i = 0; i < 16; i++) {
      if (base + i < bytes.length) {
        const byte = bytes[base + i];
        const hex = byte.toString(16).padStart(2, "0").toUpperCase();
        if (i < 8) leftParts.push(hex);
        else rightParts.push(hex);
        ascii += byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : ".";
      } else {
        if (i < 8) leftParts.push("  ");
        else rightParts.push("  ");
        ascii += " ";
      }
    }

    rows.push({
      offset,
      leftHex: leftParts.join(" "),
      rightHex: rightParts.join(" "),
      ascii,
    });
  }

  return { rows, truncatedRows: totalRows > maxRows };
}

const HexDumpView: React.FC<{ base64?: string; totalBytes?: number }> = ({ base64, totalBytes }) => {
  const bytes = useMemo(() => decodeBase64Bytes(base64), [base64]);
  const { rows, truncatedRows } = useMemo(() => buildHexRows(bytes, 512), [bytes]);

  if (bytes.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
        Empty binary stream (0 bytes).
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0">
      <div
        className="px-4 py-1.5 text-[11px] font-mono-code flex items-center justify-between border-b shrink-0"
        style={{
          backgroundColor: "var(--bg-surface-1)",
          borderColor: "var(--border-hairline)",
          color: "var(--text-muted)",
        }}
      >
        <span>OFFSET &nbsp;&nbsp;&nbsp; 00 01 02 03 04 05 06 07 &nbsp; 08 09 0A 0B 0C 0D 0E 0F</span>
        <span>
          {(totalBytes ?? bytes.length) > bytes.length || truncatedRows
            ? `Showing first ${formatBytes(Math.min(bytes.length, 512 * 16))} of ${formatBytes(totalBytes ?? bytes.length)}`
            : `${formatBytes(bytes.length)}`}
        </span>
      </div>
      <div className="flex-1 overflow-auto p-3 font-mono-code text-[12px] leading-[1.55]">
        {rows.map((row) => (
          <div
            key={row.offset}
            className="flex items-center gap-4 px-2 rounded hover:bg-[var(--bg-surface-2)] whitespace-pre"
          >
            <span style={{ color: "var(--accent-primary)" }}>{row.offset}</span>
            <span style={{ color: "var(--text-primary)" }}>
              {row.leftHex}  {row.rightHex}
            </span>
            <span
              className="pl-3 border-l"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--text-secondary)",
              }}
            >
              {row.ascii}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const BinaryFileViewer: React.FC<BinaryFileViewerProps> = ({
  buffer,
  onTreeUpdated,
  onOpenExtractedFile,
  onRevealFolder,
  onNotice,
}) => {
  const isZip = Boolean(buffer.isZip || buffer.path.toLowerCase().endsWith(".zip"));
  const isImage = Boolean(buffer.mimeType?.startsWith("image/"));

  const [viewMode, setViewMode] = useState<"primary" | "hex">(isZip || isImage ? "primary" : "hex");
  const [zipData, setZipData] = useState<ZipInspectResult | null>(null);
  const [zipLoading, setZipLoading] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [entryFilter, setEntryFilter] = useState("");
  const [selectedEntry, setSelectedEntry] = useState<string | null>(null);
  const [entryPreview, setEntryPreview] = useState<EntryPreviewPayload | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);

  const defaultDestDir = useMemo(() => {
    const clean = buffer.path.replace(/\\/g, "/");
    const lastSlash = clean.lastIndexOf("/");
    const parent = lastSlash >= 0 ? clean.slice(0, lastSlash) : "";
    const file = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
    const stem = file.replace(/\.zip$/i, "") || "extracted";
    return parent ? `${parent}/${stem}-unzipped` : `${stem}-unzipped`;
  }, [buffer.path]);

  const [destDir, setDestDir] = useState(defaultDestDir);
  const [extracting, setExtracting] = useState(false);
  const [extractResult, setExtractResult] = useState<{
    destDir: string;
    extractedCount: number;
    skippedUnsafe: number;
    extractedFiles: string[];
  } | null>(null);
  const [imageDims, setImageDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setViewMode(isZip || isImage ? "primary" : "hex");
    setDestDir(defaultDestDir);
    setExtractResult(null);
    setSelectedEntry(null);
    setEntryPreview(null);
    setImageDims(null);
  }, [buffer.path, defaultDestDir, isImage, isZip]);

  useEffect(() => {
    if (!isZip) {
      setZipData(null);
      return;
    }
    let cancelled = false;
    setZipLoading(true);
    setZipError(null);
    fetch("/api/ide/zip/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: buffer.path }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to inspect archive");
        if (!cancelled) setZipData(data as ZipInspectResult);
      })
      .catch((err) => {
        if (!cancelled) setZipError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setZipLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buffer.path, isZip]);

  const previewArchiveEntry = async (entryName: string) => {
    setSelectedEntry(entryName);
    setEntryLoading(true);
    try {
      const res = await fetch("/api/ide/zip/entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: buffer.path, entryName }),
      });
      if (res.ok) {
        const data = (await res.json()) as EntryPreviewPayload;
        setEntryPreview(data);
      }
    } finally {
      setEntryLoading(false);
    }
  };

  const handleUnzip = async () => {
    if (extracting) return;
    setExtracting(true);
    try {
      const res = await fetch("/api/ide/zip/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: buffer.path, destDir: destDir.trim() || defaultDestDir }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotice?.(data.error || "Unzip failed");
        return;
      }
      onTreeUpdated(data.tree as FileTreeNode[]);
      setExtractResult({
        destDir: data.destDir as string,
        extractedCount: data.extractedCount as number,
        skippedUnsafe: data.skippedUnsafe as number,
        extractedFiles: data.extractedFiles as string[],
      });
      onRevealFolder?.(data.destDir as string);
      onNotice?.(`Extracted ${data.extractedCount} file(s) to ${data.destDir}`);
    } finally {
      setExtracting(false);
    }
  };

  const filteredEntries = useMemo(() => {
    if (!zipData) return [];
    const q = entryFilter.trim().toLowerCase();
    if (!q) return zipData.entries;
    return zipData.entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [entryFilter, zipData]);

  const rawUrl = `/api/ide/file/raw?path=${encodeURIComponent(buffer.path)}`;

  return (
    <div className="h-full flex flex-col min-h-0" style={{ backgroundColor: "var(--bg-canvas)" }}>
      {/* Viewer Header Bar */}
      <div
        className="h-[40px] px-4 flex items-center justify-between border-b shrink-0 gap-3"
        style={{
          backgroundColor: "var(--bg-surface-1)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {isZip ? (
            <Archive className="w-4 h-4 shrink-0 text-[var(--accent-primary)]" />
          ) : isImage ? (
            <ImageIcon className="w-4 h-4 shrink-0 text-[var(--accent-primary)]" />
          ) : (
            <Binary className="w-4 h-4 shrink-0 text-[var(--accent-primary)]" />
          )}
          <span className="text-xs font-mono-code truncate text-[var(--text-primary)]">{buffer.path}</span>
          <span
            className="px-1.5 py-0.5 rounded border text-[10px] font-mono-code shrink-0"
            style={{
              borderColor: "var(--border-hairline)",
              backgroundColor: "var(--bg-surface-2)",
              color: "var(--text-secondary)",
            }}
          >
            {buffer.mimeType || "application/octet-stream"}
          </span>
          <span className="text-[11px] font-mono-code text-[var(--text-muted)] shrink-0">
            {formatBytes(buffer.sizeBytes)}
          </span>
          {imageDims && (
            <span className="text-[11px] font-mono-code text-[var(--text-muted)] shrink-0">
              {imageDims.w}×{imageDims.h}px
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(isZip || isImage) && (
            <div
              className="flex items-center rounded border overflow-hidden"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <button
                type="button"
                onClick={() => setViewMode("primary")}
                className="px-2.5 py-1 text-[11px] cursor-pointer transition-colors"
                style={{
                  backgroundColor: viewMode === "primary" ? "var(--bg-surface-3)" : "transparent",
                  color: viewMode === "primary" ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                {isZip ? "Archive" : "Preview"}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("hex")}
                className="px-2.5 py-1 text-[11px] cursor-pointer transition-colors border-l"
                style={{
                  borderColor: "var(--border-hairline)",
                  backgroundColor: viewMode === "hex" ? "var(--bg-surface-3)" : "transparent",
                  color: viewMode === "hex" ? "var(--text-primary)" : "var(--text-secondary)",
                }}
              >
                Hex Dump
              </button>
            </div>
          )}

          <a
            href={`${rawUrl}&download=1`}
            download={buffer.path.split("/").pop() || "download.bin"}
            className="h-7 px-2.5 rounded border flex items-center gap-1.5 text-[11px] hover:bg-[var(--bg-surface-2)] transition-colors"
            style={{
              borderColor: "var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </a>
        </div>
      </div>

      {/* Main Viewer Body */}
      {viewMode === "hex" || (!isZip && !isImage) ? (
        <HexDumpView base64={buffer.base64Preview} totalBytes={buffer.sizeBytes} />
      ) : isImage ? (
        <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-6">
          <div
            className="p-4 rounded border max-w-full max-h-full flex items-center justify-center"
            style={{
              borderColor: "var(--border-hairline)",
              backgroundImage:
                "linear-gradient(45deg, rgba(255,255,255,0.035) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.035) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.035) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.035) 75%)",
              backgroundSize: "20px 20px",
              backgroundPosition: "0 0, 0 10px, 10px -10px, -10px 0",
            }}
          >
            <img
              src={rawUrl}
              alt={buffer.path}
              onLoad={(e) => {
                const img = e.currentTarget;
                setImageDims({ w: img.naturalWidth, h: img.naturalHeight });
              }}
              className="max-w-full max-h-[70vh] object-contain rounded"
            />
          </div>
        </div>
      ) : (
        /* Zip Archive Inspector & Extraction Workbench */
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Extraction & Filter Toolbar */}
          <div
            className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
            style={{
              backgroundColor: "var(--bg-surface-1)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 max-w-[260px]">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="search"
                  value={entryFilter}
                  onChange={(e) => setEntryFilter(e.target.value)}
                  placeholder="Pim gik manie zip (Filter)..."
                  className="w-full h-7 pl-8 pr-2.5 rounded border text-xs focus:outline-none"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
              {zipData && (
                <span className="text-[11px] font-mono-code text-[var(--text-muted)]">
                  {zipData.fileCount} fayil · {zipData.dirCount} kano · {formatBytes(zipData.totalUncompressedBytes)} raw
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <label className="text-[11px] text-[var(--text-muted)] font-mono-code">Kano:</label>
              <input
                type="text"
                value={destDir}
                onChange={(e) => setDestDir(e.target.value)}
                placeholder="nying-kano"
                className="h-7 w-48 px-2 rounded border text-xs font-mono-code focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              />
              <button
                type="button"
                onClick={() => void handleUnzip()}
                disabled={extracting || zipLoading || Boolean(zipError)}
                className="h-7 px-3 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent-primary)",
                  color: "#091014",
                }}
              >
                {extracting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{extracting ? "Yaro zip…" : "Yar Zip (Unzip)"}</span>
              </button>
            </div>
          </div>

          {extractResult && (
            <div
              className="px-4 py-2 border-b flex items-center justify-between gap-2 text-xs shrink-0"
              style={{
                backgroundColor: "var(--accent-subtle)",
                borderColor: "var(--border-hairline)",
                color: "var(--text-primary)",
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--status-ok)]" />
                <span className="truncate">
                  Oyari fayil <strong>{extractResult.extractedCount}</strong> ei{" "}
                  <code className="font-mono-code">{extractResult.destDir}/</code>
                  {extractResult.skippedUnsafe > 0 && ` (${extractResult.skippedUnsafe} ok oyare)`}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onRevealFolder?.(extractResult.destDir)}
                  className="px-2 py-0.5 rounded border text-[11px] cursor-pointer hover:bg-[var(--bg-surface-2)]"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  Nyis Kano (Reveal)
                </button>
                {extractResult.extractedFiles[0] && (
                  <button
                    type="button"
                    onClick={() => onOpenExtractedFile(extractResult.extractedFiles[0])}
                    className="px-2 py-0.5 rounded border text-[11px] cursor-pointer hover:bg-[var(--bg-surface-2)]"
                    style={{ borderColor: "var(--border-strong)", color: "var(--accent-primary)" }}
                  >
                    Yaw Mokwongo (Open)
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Archive Split: Entries List + Entry Preview */}
          <div className="flex-1 min-h-0 flex">
            <div
              className="w-[46%] min-w-[260px] border-r overflow-y-auto"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              {zipLoading ? (
                <div className="h-full flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Nonro mar zip (Inspecting)…</span>
                </div>
              ) : zipError ? (
                <div className="p-4 text-xs text-[var(--status-error)]">{zipError}</div>
              ) : filteredEntries.length === 0 ? (
                <div className="p-4 text-xs text-[var(--text-muted)]">Onge gik moromo kod dwaro.</div>
              ) : (
                <div className="py-1">
                  {filteredEntries.map((entry) => {
                    const isSelected = selectedEntry === entry.name;
                    return (
                      <button
                        key={entry.name}
                        type="button"
                        disabled={entry.isDir}
                        onClick={() => !entry.isDir && void previewArchiveEntry(entry.name)}
                        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left transition-colors disabled:opacity-65 cursor-pointer disabled:cursor-default"
                        style={{
                          backgroundColor: isSelected ? "var(--bg-surface-3)" : "transparent",
                          color: isSelected ? "var(--text-primary)" : "var(--text-secondary)",
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {entry.isDir ? (
                            <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                          ) : (
                            <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />
                          )}
                          <span className="text-[12px] font-mono-code truncate">{entry.name}</span>
                        </div>
                        {!entry.isDir && (
                          <span className="text-[10.5px] font-mono-code text-[var(--text-muted)] shrink-0">
                            {formatBytes(entry.uncompressedSize)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Pane: Entry Preview */}
            <div className="flex-1 min-w-0 flex flex-col">
              {entryLoading ? (
                <div className="h-full flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Reading archive entry…</span>
                </div>
              ) : entryPreview ? (
                <>
                  <div
                    className="h-[34px] px-3 border-b flex items-center justify-between gap-2 shrink-0"
                    style={{
                      backgroundColor: "var(--bg-surface-1)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    <span className="text-xs font-mono-code truncate text-[var(--text-primary)]">
                      {entryPreview.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono-code text-[var(--text-muted)]">
                      <span>{entryPreview.mimeType}</span>
                      <span>{formatBytes(entryPreview.sizeBytes)}</span>
                      {extractResult && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenExtractedFile(
                              extractResult.destDir
                                ? `${extractResult.destDir}/${entryPreview.name.replace(/^\/+/, "")}`
                                : entryPreview.name,
                            )
                          }
                          className="px-2 py-0.5 rounded border text-[var(--accent-primary)] cursor-pointer hover:bg-[var(--bg-surface-2)]"
                          style={{ borderColor: "var(--border-strong)" }}
                        >
                          Open Extracted
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 overflow-auto">
                    {entryPreview.isBinary ? (
                      entryPreview.mimeType.startsWith("image/") && entryPreview.base64Preview && !entryPreview.truncated ? (
                        <div className="h-full flex items-center justify-center p-6">
                          <img
                            src={`data:${entryPreview.mimeType};base64,${entryPreview.base64Preview}`}
                            alt={entryPreview.name}
                            className="max-w-full max-h-[60vh] object-contain rounded"
                          />
                        </div>
                      ) : (
                        <HexDumpView base64={entryPreview.base64Preview} totalBytes={entryPreview.sizeBytes} />
                      )
                    ) : (
                      <pre className="p-4 text-[12px] leading-[1.6] font-mono-code text-[var(--text-primary)] whitespace-pre-wrap break-words">
                        {entryPreview.content}
                      </pre>
                    )}
                  </div>
                </>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)] p-6 text-center">
                  <FolderOpen className="w-7 h-7 opacity-35" />
                  <p>Select any file in the archive to preview its source or hex bytes without extracting.</p>
                  <p className="text-[11px] opacity-75">
                    Click <strong>Unzip to Workspace</strong> above to unpack all files into your workspace.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
