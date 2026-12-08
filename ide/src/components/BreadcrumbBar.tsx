import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  ChevronUp,
  Folder,
  FolderOpen,
  FileCode2,
  FileText,
  FunctionSquare,
  CornerDownRight,
} from "lucide-react";
import type { FileTreeNode, FunctionLensMetric } from "../types";

interface BreadcrumbBarProps {
  rootName: string;
  activePath: string;
  tree: FileTreeNode[];
  isGroupActive: boolean;
  activeSymbol?: string | null;
  codeLenses?: FunctionLensMetric[];
  onOpenFile: (relPath: string, line?: number, col?: number) => void;
  onRevealFolder?: (folderPath: string) => void;
}

function getChildrenAtFolderPath(tree: FileTreeNode[], folderPath: string): FileTreeNode[] {
  if (!folderPath) return tree;
  const parts = folderPath.split("/").filter(Boolean);
  let currentNodes = tree;
  let accumulated = "";

  for (const part of parts) {
    accumulated = accumulated ? `${accumulated}/${part}` : part;
    const match = currentNodes.find(
      (n) => n.type === "folder" && (n.path === accumulated || n.name === part),
    );
    if (!match || !match.children) return [];
    currentNodes = match.children;
  }
  return currentNodes;
}

function getParentFolderPath(relPath: string): string {
  const parts = relPath.split("/").filter(Boolean);
  if (parts.length <= 1) return "";
  return parts.slice(0, -1).join("/");
}

function renderNodeIcon(node: FileTreeNode) {
  if (node.type === "folder") {
    return <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />;
  }
  if (node.name.endsWith(".aby") || node.name.endsWith(".abu")) {
    return <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />;
  }
  if (node.name.endsWith(".ts") || node.name.endsWith(".tsx") || node.name.endsWith(".json") || node.name.endsWith(".toml")) {
    return <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />;
  }
  return <FileText className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />;
}

export const BreadcrumbBar: React.FC<BreadcrumbBarProps> = ({
  rootName,
  activePath,
  tree,
  isGroupActive,
  activeSymbol,
  codeLenses = [],
  onOpenFile,
  onRevealFolder,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [browsedPath, setBrowsedPath] = useState<string>("");
  const [dropdownLeft, setDropdownLeft] = useState<number>(8);

  const segments = useMemo(() => {
    const clean = activePath.replace(/^[/\\]+/, "");
    const parts = clean.split("/").filter(Boolean);
    const items: Array<{
      key: string;
      label: string;
      folderPath: string;
      isFile: boolean;
      isRoot: boolean;
    }> = [
      {
        key: "__root__",
        label: rootName || "workspace",
        folderPath: "",
        isFile: false,
        isRoot: true,
      },
    ];

    let acc = "";
    parts.forEach((seg, idx) => {
      acc = acc ? `${acc}/${seg}` : seg;
      const isFile = idx === parts.length - 1;
      items.push({
        key: acc,
        label: seg,
        folderPath: isFile ? getParentFolderPath(clean) : acc,
        isFile,
        isRoot: false,
      });
    });

    return items;
  }, [activePath, rootName]);

  // Close popover if activePath changes or outside click / Escape
  useEffect(() => {
    setOpenKey(null);
  }, [activePath]);

  useEffect(() => {
    if (!openKey) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenKey(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenKey(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openKey]);

  const handleToggleSegment = (
    seg: { key: string; folderPath: string; isFile: boolean },
    btnEl: HTMLButtonElement,
  ) => {
    if (openKey === seg.key) {
      setOpenKey(null);
      return;
    }
    const barRect = containerRef.current?.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    const leftOffset = barRect ? Math.max(8, Math.min(btnRect.left - barRect.left, Math.max(8, barRect.width - 288))) : 8;
    setDropdownLeft(leftOffset);
    setBrowsedPath(seg.folderPath);
    setOpenKey(seg.key);
  };

  const activeSeg = segments.find((s) => s.key === openKey) ?? null;
  const children = useMemo(() => {
    if (!openKey) return [];
    const raw = getChildrenAtFolderPath(tree, browsedPath);
    return [...raw].sort((a, b) => {
      if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [openKey, tree, browsedPath]);

  const canGoUp = browsedPath.length > 0;

  return (
    <div
      ref={containerRef}
      className="relative h-[26px] px-2.5 flex items-center gap-0.5 border-b text-[11.5px] shrink-0 select-none"
      style={{
        backgroundColor: "var(--bg-canvas)",
        borderColor: "var(--border-hairline)",
        color: "var(--text-muted)",
      }}
    >
      <nav aria-label="File breadcrumb navigation" className="flex items-center gap-0.5 overflow-x-auto min-w-0 flex-1">
        {segments.map((seg, idx) => {
          const isOpen = openKey === seg.key;
          return (
            <React.Fragment key={seg.key}>
              {idx > 0 && <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleSegment(seg, e.currentTarget);
                }}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded whitespace-nowrap cursor-pointer transition-colors hover:bg-[var(--bg-surface-2)]"
                style={{
                  backgroundColor: isOpen ? "var(--accent-subtle)" : undefined,
                  color: isOpen
                    ? "var(--accent-primary)"
                    : seg.isFile
                      ? "var(--text-primary)"
                      : "var(--text-secondary)",
                  fontWeight: seg.isFile ? 500 : 400,
                }}
                title={
                  seg.isFile
                    ? `Browse siblings & symbols in ${seg.label}`
                    : `Jump within ${seg.folderPath || rootName}`
                }
              >
                {seg.isRoot ? (
                  <FolderOpen className="w-3 h-3 shrink-0 text-[var(--accent-primary)] opacity-85" />
                ) : !seg.isFile ? (
                  <Folder className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
                ) : (
                  <FileCode2 className="w-3 h-3 shrink-0 text-[var(--accent-primary)]" />
                )}
                <span>{seg.label}</span>
              </button>
            </React.Fragment>
          );
        })}

        {isGroupActive && activeSymbol && (
          <>
            <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const fileSeg = segments[segments.length - 1];
                if (fileSeg) handleToggleSegment(fileSeg, e.currentTarget);
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded font-mono-code text-[var(--accent-primary)] whitespace-nowrap cursor-pointer hover:bg-[var(--bg-surface-2)]"
              title="Jump to function in file"
            >
              <FunctionSquare className="w-3 h-3 shrink-0 opacity-85" />
              <span>{activeSymbol}</span>
            </button>
          </>
        )}
      </nav>

      {/* Dynamic Folder / File / Symbol Hierarchy Popover */}
      {openKey && activeSeg && (
        <div
          className="absolute top-[27px] z-40 w-[280px] max-h-[340px] rounded-md border shadow-2xl flex flex-col overflow-hidden"
          style={{
            left: `${dropdownLeft}px`,
            backgroundColor: "var(--bg-surface-2)",
            borderColor: "var(--border-strong)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Breadcrumb Popover Header */}
          <div
            className="px-2.5 py-1.5 border-b flex items-center justify-between gap-2 text-[11px] font-mono-code shrink-0"
            style={{
              backgroundColor: "var(--bg-surface-1)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {canGoUp && (
                <button
                  type="button"
                  onClick={() => setBrowsedPath(getParentFolderPath(browsedPath))}
                  className="p-0.5 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                  title="Go to parent folder"
                  aria-label="Go to parent folder"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              )}
              <span className="truncate text-[var(--text-primary)]" title={browsedPath || rootName}>
                {browsedPath ? `/${browsedPath}` : `/${rootName}`}
              </span>
            </div>

            {onRevealFolder && (
              <button
                type="button"
                onClick={() => {
                  onRevealFolder(browsedPath);
                  setOpenKey(null);
                }}
                className="text-[10px] text-[var(--accent-primary)] hover:underline whitespace-nowrap cursor-pointer shrink-0"
                title="Expand this folder in Explorer sidebar"
              >
                Explorer
              </button>
            )}
          </div>

          <div className="overflow-y-auto flex-1 py-1">
            {/* Symbols section if file segment is active and has functions */}
            {activeSeg.isFile && browsedPath === activeSeg.folderPath && codeLenses.length > 0 && (
              <div className="pb-1 mb-1 border-b" style={{ borderColor: "var(--border-hairline)" }}>
                <div className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Functions in File
                </div>
                {codeLenses.map((fn) => (
                  <button
                    key={`${fn.name}-${fn.line}`}
                    type="button"
                    onClick={() => {
                      onOpenFile(activePath, fn.line, fn.col);
                      setOpenKey(null);
                    }}
                    className="w-full px-2.5 py-1 flex items-center justify-between gap-2 text-left text-[11.5px] font-mono-code hover:bg-[var(--bg-surface-3)] cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate text-[var(--text-primary)]">
                      <FunctionSquare className="w-3 h-3 shrink-0 text-[var(--accent-primary)]" />
                      <span className="truncate">
                        {fn.isCoroutine ? "miyo" : "tich"} {fn.name}()
                      </span>
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] shrink-0">:{fn.line}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Folder & File entries */}
            {children.length === 0 ? (
              <div className="px-3 py-3 text-xs text-[var(--text-muted)] text-center">
                Empty folder
              </div>
            ) : (
              children.map((node) => {
                const isCurrentFile = node.path === activePath;
                const isAncestorOfActive =
                  node.type === "folder" &&
                  (activePath === node.path || activePath.startsWith(`${node.path}/`));

                return (
                  <button
                    key={node.path}
                    type="button"
                    onClick={() => {
                      if (node.type === "folder") {
                        setBrowsedPath(node.path);
                      } else {
                        onOpenFile(node.path);
                        setOpenKey(null);
                      }
                    }}
                    className="w-full px-2.5 py-1 flex items-center justify-between gap-2 text-left text-[12px] hover:bg-[var(--bg-surface-3)] cursor-pointer"
                    style={{
                      backgroundColor: isCurrentFile ? "var(--accent-subtle)" : undefined,
                      color: isCurrentFile
                        ? "var(--accent-primary)"
                        : isAncestorOfActive
                          ? "var(--text-primary)"
                          : "var(--text-secondary)",
                    }}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      {renderNodeIcon(node)}
                      <span className="truncate">{node.name}</span>
                    </span>
                    {node.type === "folder" ? (
                      <ChevronRight className="w-3 h-3 shrink-0 text-[var(--text-muted)]" />
                    ) : isCurrentFile ? (
                      <CornerDownRight className="w-3 h-3 shrink-0 text-[var(--accent-primary)]" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
