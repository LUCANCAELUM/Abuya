import React, { useEffect, useMemo, useState } from "react";
import { FileDiff, Save, X } from "lucide-react";
import type { FlatWorkspaceFile } from "../language/vscodeHelpers";
import { AbuyaCodeEditor } from "./AbuyaCodeEditor";

interface SplitEditorPaneProps {
  files: FlatWorkspaceFile[];
  activeFile: string;
  activeCode: string;
  savedActiveCode: string;
  theme: string;
  wordWrap: boolean;
  fontSize: number;
  onClose: () => void;
  onSaveSecondary: (path: string, content: string) => Promise<void>;
}

export const SplitEditorPane: React.FC<SplitEditorPaneProps> = ({
  files,
  activeFile,
  activeCode,
  savedActiveCode,
  theme,
  wordWrap,
  fontSize,
  onClose,
  onSaveSecondary,
}) => {
  const [paneMode, setPaneMode] = useState<"editor" | "diff">("editor");
  const [secondaryPath, setSecondaryPath] = useState<string>(() => {
    const other = files.find((f) => f.path !== activeFile && (f.path.endsWith(".aby") || f.path.endsWith(".abu")));
    return other?.path ?? activeFile;
  });
  const [secondaryCode, setSecondaryCode] = useState<string>("");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!secondaryPath) return;
    void (async () => {
      try {
        const res = await fetch(`/api/ide/file?path=${encodeURIComponent(secondaryPath)}`);
        if (res.ok) {
          const j = await res.json();
          if (typeof j.content === "string") {
            setSecondaryCode(j.content);
            setDirty(false);
          }
        }
      } catch {
        // ignore
      }
    })();
  }, [secondaryPath]);

  const diffRows = useMemo(() => {
    const oldLines = savedActiveCode.split(/\r?\n/);
    const newLines = activeCode.split(/\r?\n/);
    const maxLen = Math.max(oldLines.length, newLines.length);
    const out: Array<{ ln: number; kind: "same" | "add" | "del" | "mod"; oldText?: string; newText?: string }> = [];
    for (let i = 0; i < maxLen; i++) {
      const o = oldLines[i];
      const n = newLines[i];
      if (o === n) {
        out.push({ ln: i + 1, kind: "same", newText: n ?? "" });
      } else if (o === undefined) {
        out.push({ ln: i + 1, kind: "add", newText: n });
      } else if (n === undefined) {
        out.push({ ln: i + 1, kind: "del", oldText: o });
      } else {
        out.push({ ln: i + 1, kind: "mod", oldText: o, newText: n });
      }
    }
    return out;
  }, [activeCode, savedActiveCode]);

  return (
    <div
      data-testid="split-editor-pane"
      className="flex min-w-0 flex-1 flex-col border-l border-[#1F242D] bg-[#0A0D12]"
    >
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-[#1F242D] bg-[#0D1016] px-2 font-mono text-[10px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPaneMode("editor")}
            className={`rounded px-1.5 py-0.5 ${
              paneMode === "editor" ? "bg-[#161A21] text-[#2DD4BF]" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Side Editor
          </button>
          <button
            type="button"
            data-testid="split-diff-toggle"
            onClick={() => setPaneMode("diff")}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
              paneMode === "diff" ? "bg-[#161A21] text-amber-300" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <FileDiff size={10} />
            <span>Diff vs Saved</span>
          </button>

          {paneMode === "editor" && (
            <select
              aria-label="Split file"
              value={secondaryPath}
              onChange={(e) => setSecondaryPath(e.target.value)}
              className="max-w-[160px] truncate rounded border border-[#1F242D] bg-[#101318] px-1.5 py-0.5 text-slate-200"
            >
              {files.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.path}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1">
          {paneMode === "editor" && dirty && (
            <button
              type="button"
              onClick={() => {
                void onSaveSecondary(secondaryPath, secondaryCode).then(() => setDirty(false));
              }}
              className="inline-flex items-center gap-1 rounded bg-[#2DD4BF]/15 px-1.5 py-0.5 text-[#2DD4BF] hover:bg-[#2DD4BF]/25"
            >
              <Save size={10} />
              <span>Save</span>
            </button>
          )}
          <button
            type="button"
            data-testid="close-split-pane"
            onClick={onClose}
            title="Close Split Editor"
            className="rounded p-1 text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
          >
            <X size={11} />
          </button>
        </div>
      </div>

      {paneMode === "editor" ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <AbuyaCodeEditor
            value={secondaryCode}
            onChange={(val) => {
              setSecondaryCode(val);
              setDirty(true);
            }}
            theme={theme}
            showMinimap={false}
            wordWrap={wordWrap}
            fontSize={fontSize}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-2 font-mono text-[11px] leading-relaxed">
          <div className="mb-1.5 text-[10px] text-slate-400">
            Comparing working buffer of <span className="text-[#2DD4BF]">{activeFile}</span> against saved disk copy:
          </div>
          {diffRows.map((r) => (
            <div key={r.ln} className="space-y-0.5">
              {(r.kind === "del" || r.kind === "mod") && (
                <div className="flex gap-2 bg-rose-950/35 px-1.5 text-rose-300">
                  <span className="w-7 shrink-0 text-right text-rose-500/80">{r.ln}-</span>
                  <span className="whitespace-pre-wrap">{r.oldText}</span>
                </div>
              )}
              {(r.kind === "add" || r.kind === "mod") && (
                <div className="flex gap-2 bg-emerald-950/35 px-1.5 text-emerald-300">
                  <span className="w-7 shrink-0 text-right text-emerald-500/80">{r.ln}+</span>
                  <span className="whitespace-pre-wrap">{r.newText}</span>
                </div>
              )}
              {r.kind === "same" && (
                <div className="flex gap-2 px-1.5 text-slate-400">
                  <span className="w-7 shrink-0 text-right text-slate-600">{r.ln}</span>
                  <span className="whitespace-pre-wrap">{r.newText}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
