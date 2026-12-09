import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Command,
  Copy,
  Download,
  Keyboard,
  RotateCcw,
  Search,
  Upload,
  X,
} from "lucide-react";
import {
  exportKeybindingsToJson,
  findKeybindingConflicts,
  getEffectiveKey,
  importKeybindingsFromJson,
  normalizeKeyboardEvent,
  resetAllKeybindings,
  saveKeybindings,
  type KeybindingCategory,
  type KeybindingDef,
} from "../language/keybindingManager";

interface KeybindingModalProps {
  open: boolean;
  onClose: () => void;
  bindings: KeybindingDef[];
  onBindingsChange: (bindings: KeybindingDef[]) => void;
  onNotify?: (msg: string) => void;
}

export const KeybindingModal: React.FC<KeybindingModalProps> = ({
  open,
  onClose,
  bindings,
  onBindingsChange,
  onNotify,
}) => {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<KeybindingCategory | "all">("all");
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recordedCombo, setRecordedCombo] = useState<string | null>(null);
  const [showImportBox, setShowImportBox] = useState(false);
  const [importJsonText, setImportJsonText] = useState("");
  const [copiedExport, setCopiedExport] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Focus search input when modal opens
  useEffect(() => {
    if (open) {
      setRecordingId(null);
      setRecordedCombo(null);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [open]);

  // Handle keystroke recording
  useEffect(() => {
    if (!recordingId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setRecordingId(null);
        setRecordedCombo(null);
        return;
      }

      const combo = normalizeKeyboardEvent(e);
      if (combo) {
        setRecordedCombo(combo);
        // Apply immediately
        const next = bindings.map((b) => (b.id === recordingId ? { ...b, customKey: combo } : b));
        onBindingsChange(next);
        saveKeybindings(next);
        onNotify?.(`Mapped '${combo}' to ${bindings.find((b) => b.id === recordingId)?.label}`);
        setRecordingId(null);
        setRecordedCombo(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [recordingId, bindings, onBindingsChange, onNotify]);

  const conflicts = useMemo(() => findKeybindingConflicts(bindings), [bindings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bindings.filter((b) => {
      if (selectedCategory !== "all" && b.category !== selectedCategory) return false;
      if (!q) return true;
      const key = getEffectiveKey(b).toLowerCase();
      return (
        b.label.toLowerCase().includes(q) ||
        b.dholuoLabel.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        key.includes(q) ||
        b.id.toLowerCase().includes(q)
      );
    });
  }, [bindings, search, selectedCategory]);

  const handleResetSingle = (id: string) => {
    const next = bindings.map((b) => (b.id === id ? { ...b, customKey: undefined } : b));
    onBindingsChange(next);
    saveKeybindings(next);
    onNotify?.("Reset keybinding to default");
  };

  const handleResetAll = () => {
    const defaults = resetAllKeybindings();
    onBindingsChange(defaults);
    onNotify?.("All keybindings reset to standard defaults");
  };

  const handleExport = () => {
    const json = exportKeybindingsToJson(bindings);
    void navigator.clipboard?.writeText(json);
    setCopiedExport(true);
    setTimeout(() => setCopiedExport(false), 2000);
    onNotify?.("Exported keybindings JSON to clipboard");
  };

  const handleApplyImport = () => {
    try {
      const { updated, count } = importKeybindingsFromJson(importJsonText, bindings);
      onBindingsChange(updated);
      saveKeybindings(updated);
      setShowImportBox(false);
      setImportJsonText("");
      onNotify?.(`Imported ${count} custom keybindings`);
    } catch {
      onNotify?.("Invalid keybindings JSON format");
    }
  };

  if (!open) return null;

  return (
    <div
      data-testid="keybinding-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        data-testid="keybinding-modal"
        className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-[#1F242D] bg-[#101318] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1F242D] px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2DD4BF]/15 text-[#2DD4BF]">
              <Keyboard size={16} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <span>Keyboard Shortcuts Customizer</span>
                <span className="font-mono text-[10px] text-slate-400">Gwedo Chochni</span>
              </h2>
              <p className="text-[11px] text-slate-400">
                Customize editing, debugging, and navigation shortcuts in Abuya Studio
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="close-keybinding-modal"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
          >
            <X size={16} />
          </button>
        </div>

        {/* Conflicts Alert Banner */}
        {conflicts.size > 0 && (
          <div
            data-testid="keybinding-conflicts-banner"
            className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200"
          >
            <AlertTriangle size={14} className="shrink-0 text-amber-400" />
            <div className="flex-1">
              <span className="font-semibold">{conflicts.size} shortcut collision(s) detected: </span>
              {Array.from(conflicts.entries())
                .map(([key, labels]) => `${key} (${labels.join(" & ")})`)
                .join("; ")}
            </div>
          </div>
        )}

        {/* Controls: Search and Category Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F242D] bg-[#0A0D12] px-4 py-2.5">
          <div className="relative min-w-[240px] flex-1">
            <Search size={13} className="absolute left-2.5 top-2.5 text-slate-500" />
            <input
              ref={searchInputRef}
              data-testid="keybinding-search-input"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search shortcuts or action names (e.g. Save, F5, Kadhi)..."
              className="w-full rounded-md border border-[#1F242D] bg-[#101318] py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder-slate-500 focus:border-[#2DD4BF] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 font-mono text-[10px]">
            {(
              [
                { id: "all", label: "All" },
                { id: "editing", label: "Editing" },
                { id: "debugging", label: "Debugging" },
                { id: "panels", label: "Panels" },
                { id: "tools", label: "Tools" },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`rounded px-2 py-1 transition ${
                  selectedCategory === cat.id
                    ? "bg-[#2DD4BF]/15 font-semibold text-[#2DD4BF] ring-1 ring-[#2DD4BF]/40"
                    : "text-slate-400 hover:bg-[#161A21] hover:text-slate-200"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Recording Keystroke Indicator */}
        {recordingId && (
          <div
            data-testid="recording-keystroke-banner"
            className="flex items-center justify-between border-b border-[#2DD4BF]/40 bg-[#2DD4BF]/10 px-4 py-2.5 text-xs text-[#2DD4BF] animate-pulse"
          >
            <div className="flex items-center gap-2">
              <Keyboard size={14} />
              <span>
                Recording shortcut for{" "}
                <strong>{bindings.find((b) => b.id === recordingId)?.label}</strong>. Press keys
                now...
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setRecordingId(null);
                setRecordedCombo(null);
              }}
              className="rounded bg-[#0A0D12] px-2 py-0.5 text-[10px] text-slate-300 hover:text-white"
            >
              Cancel (Esc)
            </button>
          </div>
        )}

        {/* Shortcuts List / Table */}
        <div className="min-h-0 flex-1 overflow-auto divide-y divide-[#1F242D]/60 p-2">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No keyboard shortcuts found matching &quot;{search}&quot;.
            </div>
          ) : (
            filtered.map((binding) => {
              const currentKey = getEffectiveKey(binding);
              const isCustom = Boolean(binding.customKey && binding.customKey !== binding.defaultKey);
              const isRecording = recordingId === binding.id;
              const hasConflict = (conflicts.get(currentKey.toLowerCase())?.length ?? 0) > 1;

              return (
                <div
                  key={binding.id}
                  data-testid={`keybinding-row-${binding.id}`}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg p-2.5 transition ${
                    isRecording
                      ? "border border-[#2DD4BF] bg-[#2DD4BF]/10"
                      : "hover:bg-[#161A21]/70"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-slate-200">{binding.label}</span>
                      <span className="rounded bg-[#161A21] px-1.5 py-0.5 font-mono text-[9px] text-[#2DD4BF]">
                        {binding.dholuoLabel}
                      </span>
                      <span className="rounded border border-[#1F242D] px-1 font-mono text-[9px] text-slate-500 uppercase">
                        {binding.category}
                      </span>
                      {isCustom && (
                        <span className="rounded bg-sky-500/15 px-1 font-mono text-[9px] text-sky-300">
                          customized
                        </span>
                      )}
                      {hasConflict && (
                        <span className="flex items-center gap-0.5 rounded bg-rose-500/15 px-1 font-mono text-[9px] text-rose-300">
                          <AlertTriangle size={9} /> collision
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">{binding.description}</p>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                    {/* Rendered Shortcut Key Badge */}
                    <button
                      type="button"
                      data-testid={`record-key-btn-${binding.id}`}
                      onClick={() => setRecordingId(binding.id)}
                      title="Click to record a new shortcut"
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-mono text-xs font-bold transition shadow-xs ${
                        isRecording
                          ? "border-[#2DD4BF] bg-[#2DD4BF] text-slate-950 ring-2 ring-[#2DD4BF]/50"
                          : hasConflict
                            ? "border-rose-500/60 bg-rose-500/10 text-rose-300 hover:border-rose-400"
                            : "border-[#1F242D] bg-[#0A0D12] text-slate-200 hover:border-[#2DD4BF]/60 hover:text-[#2DD4BF]"
                      }`}
                    >
                      {isRecording ? "Press Keys..." : currentKey}
                    </button>

                    {isCustom && (
                      <button
                        type="button"
                        data-testid={`reset-key-btn-${binding.id}`}
                        onClick={() => handleResetSingle(binding.id)}
                        title={`Reset to default (${binding.defaultKey})`}
                        className="rounded p-1 text-slate-400 hover:bg-[#161A21] hover:text-amber-300"
                      >
                        <RotateCcw size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Import JSON Popover / Drawer */}
        {showImportBox && (
          <div className="border-t border-[#1F242D] bg-[#0A0D12] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
              <span>Import Custom Keybindings JSON</span>
              <button
                type="button"
                onClick={() => setShowImportBox(false)}
                className="text-slate-500 hover:text-slate-300"
              >
                <X size={13} />
              </button>
            </div>
            <textarea
              data-testid="import-keybindings-textarea"
              rows={4}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder='Paste exported JSON (e.g. { "debug.run": "F6", "file.save": "Ctrl+Shift+S" })...'
              className="w-full rounded border border-[#1F242D] bg-[#101318] p-2 font-mono text-xs text-slate-200 placeholder-slate-600 focus:border-[#2DD4BF] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportBox(false)}
                className="rounded border border-[#1F242D] px-2.5 py-1 text-xs text-slate-400"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="apply-import-btn"
                onClick={handleApplyImport}
                className="rounded bg-[#2DD4BF] px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-teal-300"
              >
                Apply Keybindings
              </button>
            </div>
          </div>
        )}

        {/* Modal Footer Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1F242D] bg-[#0A0D12] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="reset-all-keybindings-btn"
              onClick={handleResetAll}
              className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-500"
            >
              <RotateCcw size={11} />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              data-testid="export-keybindings-btn"
              onClick={handleExport}
              className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-500"
            >
              {copiedExport ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
              <span>{copiedExport ? "Copied JSON!" : "Export JSON"}</span>
            </button>
            <button
              type="button"
              data-testid="toggle-import-box-btn"
              onClick={() => setShowImportBox((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-slate-500"
            >
              <Upload size={11} />
              <span>Import JSON</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="done-keybindings-btn"
            onClick={onClose}
            className="rounded bg-[#2DD4BF] px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-300 transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
