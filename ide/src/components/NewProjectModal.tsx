import React, { useState } from "react";
import { FolderPlus, Sparkles, X, CheckCircle2 } from "lucide-react";

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onProjectCreated: (entryPath: string, code: string, tree: any[]) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({ open, onClose, onProjectCreated }) => {
  const [projectName, setProjectName] = useState("my-abuya-app");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch("/api/ide/init-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectName }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || "Failed to initialize project");
      }

      // Fetch the scaffolded main.aby content
      const fileResp = await fetch(`/api/ide/file?path=${encodeURIComponent(data.entryPath)}`);
      const fileData = await fileResp.json();
      const code = fileData.content ?? "";

      onProjectCreated(data.entryPath, code, data.tree);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to initialize project");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-xl border border-[#1F242D] bg-[#101318] p-6 shadow-2xl text-slate-100">
        <div className="flex items-center justify-between border-b border-[#1F242D] pb-4 mb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2DD4BF]/15 text-[#2DD4BF]">
              <FolderPlus size={18} />
            </div>
            <div>
              <h3 className="font-mono text-sm font-bold tracking-wide">New Abuya Project Wizard</h3>
              <p className="text-xs text-slate-400">Initialize a new package with standard scaffolding</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Project Name</label>
            <input
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g. abuya-mobile-hub"
              className="w-full rounded-lg border border-[#1F242D] bg-[#0A0D12] px-3 py-2 text-xs font-mono text-slate-100 focus:border-[#2DD4BF] focus:outline-none"
              required
            />
          </div>

          <div className="rounded-lg border border-[#1F242D] bg-[#0A0D12] p-3 space-y-2 font-mono text-[11px] text-slate-300">
            <div className="text-slate-400 font-semibold mb-1">Generated Scaffolding:</div>
            <div className="flex items-center gap-2">
              <CheckCircle2 size={12} className="text-[#2DD4BF]" />
              <span>Abuya.toml (Manifest & Capabilities)</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 size={12} className="text-[#2DD4BF]" />
              <span>src/main.aby (tich __main__() entrypoint)</span>
            </div>
          </div>

          {error && <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 p-2 text-xs text-rose-300">{error}</div>}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1F242D]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#1F242D] bg-[#161A21] px-3 py-1.5 text-xs text-slate-300 hover:border-slate-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2DD4BF] px-4 py-1.5 text-xs font-semibold text-[#0A0D12] hover:bg-teal-300 disabled:opacity-50"
            >
              <Sparkles size={13} />
              <span>{loading ? "Initializing..." : "Create Project"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
