import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Binary,
  ChevronRight,
  ChevronDown,
  FilePlus,
  FolderPlus,
  FolderUp,
  Image as ImageIcon,
  Pencil,
  Trash2,
  Folder,
  FileCode2,
  FileText,
  RefreshCw,
} from "lucide-react";
import type { FileTreeNode } from "../types";

interface FileExplorerProps {
  tree: FileTreeNode[];
  activePath: string | null;
  dirtyPaths: Set<string>;
  gitChangedPaths: Map<string, string>;
  onOpenFile: (path: string) => void;
  onCreateEntry: (parentDir: string, name: string, type: "file" | "folder") => Promise<void>;
  onRenameEntry: (oldPath: string, newName: string) => Promise<void>;
  onDeleteEntry: (path: string) => Promise<void>;
  onImportLocalFiles: (files: FileList | File[], targetDir?: string) => Promise<void>;
  onRefresh: () => void;
  revealFolderRequest?: { path: string; seq: number } | null;
}

function filterTree(nodes: FileTreeNode[], query: string): FileTreeNode[] {
  if (!query.trim()) return nodes;
  const q = query.toLowerCase();
  const out: FileTreeNode[] = [];
  for (const node of nodes) {
    if (node.type === "folder") {
      const children = filterTree(node.children ?? [], query);
      if (node.name.toLowerCase().includes(q) || children.length > 0) {
        out.push({ ...node, children });
      }
    } else if (node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q)) {
      out.push(node);
    }
  }
  return out;
}

function getFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".zip") || lower.endsWith(".tar") || lower.endsWith(".gz") || lower.endsWith(".7z")) {
    return <Archive className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />;
  }
  if (
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".gif") ||
    lower.endsWith(".webp") ||
    lower.endsWith(".ico")
  ) {
    return <ImageIcon className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />;
  }
  if (
    lower.endsWith(".wasm") ||
    lower.endsWith(".abyc") ||
    lower.endsWith(".o") ||
    lower.endsWith(".so") ||
    lower.endsWith(".dll") ||
    lower.endsWith(".exe") ||
    lower.endsWith(".bin") ||
    lower.endsWith(".pdf")
  ) {
    return <Binary className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />;
  }
  if (lower.endsWith(".aby") || lower.endsWith(".abu")) {
    return <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]" />;
  }
  if (lower.endsWith(".toml") || lower.endsWith(".json") || lower.endsWith(".ts") || lower.endsWith(".tsx")) {
    return <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />;
  }
  return <FileText className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />;
}

export const FileExplorer: React.FC<FileExplorerProps> = ({
  tree,
  activePath,
  dirtyPaths,
  gitChangedPaths,
  onOpenFile,
  onCreateEntry,
  onRenameEntry,
  onDeleteEntry,
  onImportLocalFiles,
  onRefresh,
  revealFolderRequest,
}) => {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(["examples", "src", "src/abuya", "src/abuya/lang", "docs"]));
  const [creating, setCreating] = useState<{ parentDir: string; type: "file" | "folder" } | null>(null);
  const [createValue, setCreateValue] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [dropFolderTarget, setDropFolderTarget] = useState<string | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!revealFolderRequest) return;
    const folder = revealFolderRequest.path.replace(/^[/\\]+/, "");
    if (!folder) return;
    const parts = folder.split("/").filter(Boolean);
    setExpanded((prev) => {
      const next = new Set(prev);
      let acc = "";
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        next.add(acc);
      }
      return next;
    });
  }, [revealFolderRequest]);

  const visibleTree = useMemo(() => filterTree(tree, filter), [tree, filter]);

  const toggleFolder = (folderPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const submitCreate = async () => {
    if (!creating || !createValue.trim()) {
      setCreating(null);
      return;
    }
    await onCreateEntry(creating.parentDir, createValue.trim(), creating.type);
    if (creating.parentDir) {
      setExpanded((prev) => new Set(prev).add(creating.parentDir));
    }
    setCreating(null);
    setCreateValue("");
  };

  const submitRename = async () => {
    if (!renamingPath || !renameValue.trim()) {
      setRenamingPath(null);
      return;
    }
    await onRenameEntry(renamingPath, renameValue.trim());
    setRenamingPath(null);
    setRenameValue("");
  };

  const renderCreateInput = (depth: number) => {
    if (!creating) return null;
    return (
      <div className="flex items-center gap-1.5 py-1 pr-2" style={{ paddingLeft: `${depth * 12 + 12}px` }}>
        {creating.type === "folder" ? (
          <Folder className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
        ) : (
          <FileCode2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
        )}
        <input
          autoFocus
          value={createValue}
          onChange={(e) => setCreateValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submitCreate();
            if (e.key === "Escape") setCreating(null);
          }}
          onBlur={() => void submitCreate()}
          placeholder={creating.type === "folder" ? "folder_name" : "program.aby"}
          className="w-full h-6 px-1.5 rounded border text-xs font-mono-code focus:outline-none"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--accent-primary)",
            color: "var(--text-primary)",
          }}
        />
      </div>
    );
  };

  const renderNodes = (nodes: FileTreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      const isFolder = node.type === "folder";
      const isOpen = filter.trim().length > 0 || expanded.has(node.path);
      const isActive = activePath === node.path;
      const isDirty = dirtyPaths.has(node.path);
      const gitStatus = gitChangedPaths.get(node.path);

      if (renamingPath === node.path) {
        return (
          <div key={node.path} className="flex items-center gap-1.5 py-1 pr-2" style={{ paddingLeft: `${depth * 12 + 8}px` }}>
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitRename();
                if (e.key === "Escape") setRenamingPath(null);
              }}
              onBlur={() => void submitRename()}
              className="w-full h-6 px-1.5 rounded border text-xs font-mono-code focus:outline-none"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--accent-primary)",
                color: "var(--text-primary)",
              }}
            />
          </div>
        );
      }

      return (
        <div key={node.path}>
          <div
            onClick={() => (isFolder ? toggleFolder(node.path) : onOpenFile(node.path))}
            onDragOver={(e) => {
              if (!isFolder || !e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              e.stopPropagation();
              setDropFolderTarget(node.path);
            }}
            onDragLeave={() => {
              if (dropFolderTarget === node.path) setDropFolderTarget(null);
            }}
            onDrop={(e) => {
              if (!isFolder || !e.dataTransfer.files?.length) return;
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFiles(false);
              setDropFolderTarget(null);
              void onImportLocalFiles(e.dataTransfer.files, node.path);
            }}
            className="group flex items-center justify-between h-[26px] pr-2 cursor-pointer transition-colors select-none"
            style={{
              paddingLeft: `${depth * 12 + 8}px`,
              backgroundColor:
                dropFolderTarget === node.path
                  ? "var(--accent-subtle)"
                  : isActive
                    ? "var(--bg-surface-3)"
                    : "transparent",
              color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isFolder ? (
                <>
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                  )}
                  <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />
                </>
              ) : (
                <>
                  <span className="w-3.5 shrink-0" />
                  {getFileIcon(node.name)}
                </>
              )}
              <span className="truncate text-[12.5px]">{node.name}</span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {isDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: "var(--status-warn)" }}
                  title="Unsaved changes"
                />
              )}
              {gitStatus && (
                <span
                  className="text-[10px] font-mono-code font-semibold"
                  style={{
                    color: gitStatus.includes("?") || gitStatus.includes("A") ? "var(--status-ok)" : "var(--status-warn)",
                  }}
                >
                  {gitStatus}
                </span>
              )}
              <div className="hidden group-hover:flex items-center gap-0.5">
                {isFolder && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpanded((prev) => new Set(prev).add(node.path));
                      setCreating({ parentDir: node.path, type: "file" });
                      setCreateValue("");
                    }}
                    className="p-0.5 rounded hover:bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    title="New File Inside"
                  >
                    <FilePlus className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenamingPath(node.path);
                    setRenameValue(node.name);
                  }}
                  className="p-0.5 rounded hover:bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  title="Rename"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void onDeleteEntry(node.path);
                  }}
                  className="p-0.5 rounded hover:bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--status-error)]"
                  title="Delete"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {isFolder && isOpen && (
            <div>
              {creating?.parentDir === node.path && renderCreateInput(depth + 1)}
              {renderNodes(node.children ?? [], depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div
      className="flex flex-col h-full relative"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files?.length) return;
        e.preventDefault();
        setIsDraggingFiles(false);
        setDropFolderTarget(null);
        void onImportLocalFiles(e.dataTransfer.files, "");
      }}
    >
      <input
        ref={localFileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            void onImportLocalFiles(files, "");
          }
          e.target.value = "";
        }}
      />

      <div
        className="h-[34px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)]">FAYIL (EXPLORER)</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => localFileInputRef.current?.click()}
            className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer"
            title="Yaw Fayil, Binary, kata .zip (Ctrl+O)"
            aria-label="Yaw Fayil kata Zip"
          >
            <FolderUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating({ parentDir: "", type: "file" });
              setCreateValue("");
            }}
            className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Fayil Manyien (New File)"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating({ parentDir: "", type: "folder" });
              setCreateValue("");
            }}
            className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Kano Manyien (New Folder)"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            title="Kwed Manyien (Refresh)"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="p-2 border-b shrink-0" style={{ borderColor: "var(--border-hairline)" }}>
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Many fayil (Filter)..."
          className="w-full h-[26px] px-2 rounded border text-xs focus:outline-none"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-hairline)",
            color: "var(--text-primary)",
          }}
        />
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {creating?.parentDir === "" && renderCreateInput(0)}
        {renderNodes(visibleTree)}
      </div>

      {isDraggingFiles && (
        <div
          className="absolute inset-1 rounded border-2 border-dashed flex flex-col items-center justify-center gap-1.5 pointer-events-none z-20"
          style={{
            borderColor: "var(--accent-primary)",
            backgroundColor: "rgba(9, 14, 18, 0.85)",
            color: "var(--text-primary)",
          }}
        >
          <FolderUp className="w-6 h-6 text-[var(--accent-primary)]" />
          <span className="text-xs font-medium">Ket fayil, binary kata .zip ka</span>
          <span className="text-[11px] text-[var(--text-muted)]">
            {dropFolderTarget ? `Ei kano mar ${dropFolderTarget}/` : "Ei mwandu mar kom (Workspace root)"}
          </span>
        </div>
      )}
    </div>
  );
};
