import React, { useState } from "react";
import { X, Map as MapIcon, FileCode2, Columns2, FlaskConical, Archive, Image as ImageIcon, Binary } from "lucide-react";
import type { ParsedDiagnostic } from "../language/errorParser";
import type { EditorGroupState, FileTreeNode, FunctionLensMetric, GutterDiffHunk, OpenBuffer } from "../types";
import { AbuyaEditor } from "./AbuyaEditor";
import { BinaryFileViewer } from "./BinaryFileViewer";
import { BreadcrumbBar } from "./BreadcrumbBar";

interface EditorSplitViewProps {
  groups: EditorGroupState[];
  activeGroupId: string;
  buffers: Record<string, OpenBuffer>;
  themeId: string;
  minimapEnabled: boolean;
  onToggleMinimap: () => void;
  onSelectGroup: (groupId: string) => void;
  onSelectTab: (groupId: string, path: string) => void;
  onCloseTab: (groupId: string, path: string) => void;
  onReorderTab: (groupId: string, fromIndex: number, toIndex: number) => void;
  onMoveTabToOtherGroup: (fromGroupId: string, toGroupId: string, path: string) => void;
  onChangeBuffer: (path: string, content: string) => void;
  onSaveBuffer: (path: string) => void;
  onRunActive: () => void;
  onCursorChange: (line: number, col: number) => void;
  diagnostics: ParsedDiagnostic[];
  gitDiffs: Record<string, GutterDiffHunk>;
  codeLensesByPath: Record<string, FunctionLensMetric[]>;
  highlightSpan: { path: string; line: number; col: number; length?: number; seq: number } | null;
  jumpTo: { path: string; line: number; col: number; seq: number } | null;
  onInspectFunction: (fnName: string) => void;
  activeSymbol?: string | null;
  onOpenPlayground?: () => void;
  tree: FileTreeNode[];
  rootName: string;
  onOpenFileInGroup: (groupId: string, relPath: string, line?: number, col?: number) => void;
  onRevealFolder?: (folderPath: string) => void;
  onTreeUpdated?: (tree: FileTreeNode[]) => void;
  onNotice?: (msg: string) => void;
}

export const EditorSplitView: React.FC<EditorSplitViewProps> = ({
  groups,
  activeGroupId,
  buffers,
  themeId,
  minimapEnabled,
  onToggleMinimap,
  onSelectGroup,
  onSelectTab,
  onCloseTab,
  onReorderTab,
  onMoveTabToOtherGroup,
  onChangeBuffer,
  onSaveBuffer,
  onRunActive,
  onCursorChange,
  diagnostics,
  gitDiffs,
  codeLensesByPath,
  highlightSpan,
  jumpTo,
  onInspectFunction,
  activeSymbol,
  onOpenPlayground,
  tree,
  rootName,
  onOpenFileInGroup,
  onRevealFolder,
  onTreeUpdated,
  onNotice,
}) => {
  const [dragState, setDragState] = useState<{ groupId: string; index: number; path: string } | null>(null);

  return (
    <div className="flex-1 flex min-w-0 min-h-0">
      {groups.map((group, groupIdx) => {
        const activePath = group.activeTab;
        const activeBuf = activePath ? buffers[activePath] : undefined;
        const isGroupActive = group.id === activeGroupId;

        return (
          <div
            key={group.id}
            onClick={() => onSelectGroup(group.id)}
            className="flex-1 flex flex-col min-w-0 min-h-0"
            style={{
              borderLeft: groupIdx > 0 ? "1px solid var(--border-hairline)" : undefined,
              backgroundColor: "var(--bg-canvas)",
            }}
          >
            {/* Tab Bar */}
            <div
              className="h-[34px] shrink-0 flex items-center justify-between border-b overflow-x-auto select-none"
              style={{
                backgroundColor: "var(--bg-surface-1)",
                borderColor: "var(--border-hairline)",
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragState && dragState.groupId !== group.id) {
                  onMoveTabToOtherGroup(dragState.groupId, group.id, dragState.path);
                  setDragState(null);
                }
              }}
            >
              <div className="flex items-center h-full min-w-0">
                {group.tabs.map((tabPath, idx) => {
                  const buf = buffers[tabPath];
                  const fileName = tabPath.split("/").pop() || tabPath;
                  const isActive = tabPath === activePath;
                  const hasError = diagnostics.some((d) => {
                    if (d.severity !== "error") return false;
                    const df = d.file.replace(/^\.\//, "");
                    const tp = tabPath.replace(/^\.\//, "");
                    return df === tp || df.endsWith(`/${tp}`);
                  });

                  return (
                    <div
                      key={tabPath}
                      draggable
                      onDragStart={() => setDragState({ groupId: group.id, index: idx, path: tabPath })}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.stopPropagation();
                        if (!dragState) return;
                        if (dragState.groupId === group.id) {
                          onReorderTab(group.id, dragState.index, idx);
                        } else {
                          onMoveTabToOtherGroup(dragState.groupId, group.id, dragState.path);
                        }
                        setDragState(null);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectGroup(group.id);
                        onSelectTab(group.id, tabPath);
                      }}
                      className="group relative h-full px-3 flex items-center gap-2 border-r cursor-pointer shrink-0 transition-colors"
                      style={{
                        backgroundColor: isActive ? "var(--bg-canvas)" : "var(--bg-surface-1)",
                        borderColor: "var(--border-hairline)",
                        color: hasError
                          ? "var(--status-error)"
                          : isActive
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                      }}
                    >
                      {isActive && (
                        <span
                          className="absolute top-0 left-0 right-0 h-[2px]"
                          style={{
                            backgroundColor: isGroupActive ? "var(--accent-primary)" : "var(--border-strong)",
                          }}
                        />
                      )}
                      {buf?.isZip || tabPath.toLowerCase().endsWith(".zip") ? (
                        <Archive className="w-3.5 h-3.5 shrink-0 opacity-85 text-[var(--accent-primary)]" />
                      ) : buf?.mimeType?.startsWith("image/") ? (
                        <ImageIcon className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      ) : buf?.isBinary ? (
                        <Binary className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      ) : (
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      )}
                      <span className="text-[12.5px] whitespace-nowrap">{fileName}</span>
                      {buf?.isDirty ? (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: "var(--status-warn)" }}
                          title="Unsaved changes"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCloseTab(group.id, tabPath);
                          }}
                          className="opacity-60 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--bg-surface-3)]"
                          aria-label={`Close ${fileName}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-1 px-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleMinimap();
                  }}
                  className="p-1 rounded transition-colors cursor-pointer"
                  style={{
                    color: minimapEnabled ? "var(--accent-primary)" : "var(--text-muted)",
                    backgroundColor: minimapEnabled ? "var(--accent-subtle)" : "transparent",
                  }}
                  title="Toggle Minimap"
                  aria-label="Toggle Minimap"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Dynamic Breadcrumb Navigation */}
            {activePath && (
              <BreadcrumbBar
                rootName={rootName}
                activePath={activePath}
                tree={tree}
                isGroupActive={isGroupActive}
                activeSymbol={activeSymbol}
                codeLenses={codeLensesByPath[activePath] ?? []}
                onOpenFile={(relPath, line, col) => onOpenFileInGroup(group.id, relPath, line, col)}
                onRevealFolder={onRevealFolder}
              />
            )}

            {/* Editor Surface */}
            <div className="flex-1 min-h-0 relative">
              {activeBuf ? (
                activeBuf.isBinary ? (
                  <BinaryFileViewer
                    buffer={activeBuf}
                    onTreeUpdated={(nextTree) => onTreeUpdated?.(nextTree)}
                    onOpenExtractedFile={(relPath) => onOpenFileInGroup(group.id, relPath)}
                    onRevealFolder={onRevealFolder}
                    onNotice={onNotice}
                  />
                ) : (
                  <AbuyaEditor
                    filePath={activeBuf.path}
                    value={activeBuf.content}
                    language={activeBuf.language}
                    themeId={themeId}
                    minimapEnabled={minimapEnabled}
                    diagnostics={diagnostics}
                    gitDiff={gitDiffs[activeBuf.path] ?? { added: [], modified: [], deleted: [] }}
                    codeLenses={codeLensesByPath[activeBuf.path] ?? []}
                    highlightSpan={
                      highlightSpan && highlightSpan.path === activeBuf.path ? highlightSpan : null
                    }
                    jumpTo={jumpTo && jumpTo.path === activeBuf.path ? jumpTo : null}
                    onChange={(val) => onChangeBuffer(activeBuf.path, val)}
                    onSave={() => onSaveBuffer(activeBuf.path)}
                    onRun={onRunActive}
                    onCursorChange={onCursorChange}
                    onFocusPane={() => onSelectGroup(group.id)}
                    onInspectFunction={onInspectFunction}
                  />
                )
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
                  <Columns2 className="w-8 h-8 opacity-30" />
                  <p className="text-xs">Select a file from the Explorer or press Ctrl+P to jump to a file.</p>
                  {onOpenPlayground && (
                    <button
                      type="button"
                      onClick={onOpenPlayground}
                      className="px-3 py-1 rounded border text-[11px] font-mono-code flex items-center gap-1.5 cursor-pointer hover:bg-[var(--bg-surface-2)]"
                      style={{
                        borderColor: "var(--border-strong)",
                        color: "var(--accent-primary)",
                      }}
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>Open Interactive Playground</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
