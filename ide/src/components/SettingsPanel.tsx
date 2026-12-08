import React, { useEffect, useMemo, useState } from "react";
import { Keyboard, RotateCcw, Search, X, AlertTriangle, Check, Map as MapIcon, Bot, Cpu, RefreshCw } from "lucide-react";
import { loadSavedLspCommand, lspClient, type LspServerStatus } from "../language/lspClient";
import type { PaletteCommand } from "./CommandPalette";
import type { ThemeId } from "../types";
import { CustomAiSettings } from "./CustomAiSettings";
import {
  DEFAULT_COMMAND_SHORTCUTS,
  formatKeyboardEvent,
  normalizeShortcutString,
} from "../state/keybindings";

interface SettingsPanelProps {
  commands: PaletteCommand[];
  overrides: Record<string, string>;
  onSetShortcut: (commandId: string, shortcut: string) => void;
  onResetShortcut: (commandId: string) => void;
  onResetAllShortcuts: () => void;
  onRecordingChange: (recording: boolean) => void;
  themeId: ThemeId;
  onSelectTheme: (t: ThemeId) => void;
  minimapEnabled: boolean;
  onToggleMinimap: () => void;
  lspStatus?: LspServerStatus | null;
  onLspStatusChange?: (status: LspServerStatus) => void;
  onNotify?: (msg: string) => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  commands,
  overrides,
  onSetShortcut,
  onResetShortcut,
  onResetAllShortcuts,
  onRecordingChange,
  themeId,
  onSelectTheme,
  minimapEnabled,
  onToggleMinimap,
  lspStatus,
  onLspStatusChange,
  onNotify = () => {},
}) => {
  const [activeTab, setActiveTab] = useState<"shortcuts" | "ai">("shortcuts");
  const [query, setQuery] = useState("");
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recordingNote, setRecordingNote] = useState<string | null>(null);
  const [lspCmdInput, setLspCmdInput] = useState(() => loadSavedLspCommand());
  const [lspBusy, setLspBusy] = useState(false);

  useEffect(() => {
    onRecordingChange(recordingId !== null);
    return () => onRecordingChange(false);
  }, [recordingId, onRecordingChange]);

  useEffect(() => {
    if (!recordingId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        setRecordingId(null);
        setRecordingNote(null);
        return;
      }

      if (e.key === "Backspace" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        onSetShortcut(recordingId, "");
        setRecordingId(null);
        setRecordingNote(null);
        return;
      }

      const formatted = formatKeyboardEvent(e);
      if (!formatted) {
        setRecordingNote("Include Ctrl, Alt, or F-key");
        return;
      }

      onSetShortcut(recordingId, formatted);
      setRecordingId(null);
      setRecordingNote(null);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingId, onSetShortcut]);

  const shortcutUsage = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const cmd of commands) {
      const norm = normalizeShortcutString(cmd.shortcut ?? "");
      if (!norm) continue;
      const list = map.get(norm) ?? [];
      list.push(cmd.title);
      map.set(norm, list);
    }
    return map;
  }, [commands]);

  const filteredCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.shortcut ?? "").toLowerCase().includes(q),
    );
  }, [commands, query]);

  const hasOverrides = Object.keys(overrides).length > 0;

  return (
    <div className="flex flex-col h-full min-h-0 select-none">
      {/* Header */}
      <div
        className="h-[34px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)]">
          SETTINGS & KEYBINDINGS
        </span>
        {hasOverrides && (
          <button
            type="button"
            onClick={() => {
              setRecordingId(null);
              onResetAllShortcuts();
            }}
            className="text-[10.5px] font-mono-code text-[var(--accent-primary)] hover:underline flex items-center gap-1 cursor-pointer"
            title="Reset all customized keyboard shortcuts to defaults"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset All</span>
          </button>
        )}
      </div>

      {/* Quick Studio Preferences */}
      <div
        className="p-2.5 border-b space-y-2 shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Appearance
        </div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ["obsidian", "Obsidian"],
              ["lolwe-dusk", "Lolwe"],
              ["daylight", "Daylight"],
            ] as const
          ).map(([id, label]) => {
            const active = themeId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTheme(id)}
                className="px-2 py-1 rounded border text-[11px] font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? "var(--accent-subtle)" : "var(--bg-surface-2)",
                  borderColor: active ? "var(--accent-primary)" : "var(--border-hairline)",
                  color: active ? "var(--accent-primary)" : "var(--text-secondary)",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleMinimap}
          className="w-full px-2 py-1.5 rounded border flex items-center justify-between text-[11.5px] cursor-pointer hover:bg-[var(--bg-surface-2)]"
          style={{
            backgroundColor: "var(--bg-surface-2)",
            borderColor: "var(--border-hairline)",
            color: "var(--text-primary)",
          }}
        >
          <span className="flex items-center gap-1.5">
            <MapIcon className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>Editor Minimap</span>
          </span>
          <span
            className="text-[10.5px] font-mono-code px-1.5 py-0.5 rounded"
            style={{
              backgroundColor: minimapEnabled ? "var(--accent-subtle)" : "var(--bg-surface-3)",
              color: minimapEnabled ? "var(--accent-primary)" : "var(--text-muted)",
            }}
          >
            {minimapEnabled ? "ON" : "OFF"}
          </span>
        </button>
      </div>

      {/* Tab Switcher: Shortcuts & LSP / AI Copilot */}
      <div
        className="px-2.5 py-1.5 border-b grid grid-cols-2 gap-1 shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <button
          type="button"
          onClick={() => setActiveTab("shortcuts")}
          className="px-2 py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
          style={{
            backgroundColor: activeTab === "shortcuts" ? "var(--accent-subtle)" : "var(--bg-surface-2)",
            color: activeTab === "shortcuts" ? "var(--accent-primary)" : "var(--text-secondary)",
          }}
        >
          <Keyboard className="w-3 h-3" />
          <span>Studio & LSP</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("ai")}
          className="px-2 py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
          style={{
            backgroundColor: activeTab === "ai" ? "var(--accent-subtle)" : "var(--bg-surface-2)",
            color: activeTab === "ai" ? "var(--accent-primary)" : "var(--text-secondary)",
          }}
        >
          <Bot className="w-3 h-3" />
          <span>AI Copilot</span>
        </button>
      </div>

      {activeTab === "ai" ? (
        <div className="flex-1 overflow-y-auto min-h-0 p-2">
          <CustomAiSettings onNotify={onNotify} />
        </div>
      ) : (
        <>
          {/* External Abuya LSP Configuration */}
          <div
            className="p-2.5 border-b space-y-1.5 shrink-0"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                <Cpu className="w-3 h-3" />
                <span>External Abuya LSP</span>
              </span>
              <span
                className="text-[10px] font-mono-code px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor:
                    lspStatus?.transport === "external-stdio" ? "var(--accent-subtle)" : "var(--bg-surface-3)",
                  color:
                    lspStatus?.transport === "external-stdio" ? "var(--accent-primary)" : "var(--text-muted)",
                }}
              >
                {lspStatus?.transport === "external-stdio"
                  ? `stdio · ${lspStatus.indexedFiles} files`
                  : "fallback"}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={lspCmdInput}
                onChange={(e) => setLspCmdInput(e.target.value)}
                placeholder="Default: abuya lsp (stdio JSON-RPC)"
                className="flex-1 min-w-0 h-[26px] px-2 rounded border text-[11px] font-mono-code bg-transparent text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-surface-2)",
                  borderColor: "var(--border-hairline)",
                }}
              />
              <button
                type="button"
                disabled={lspBusy}
                onClick={async () => {
                  setLspBusy(true);
                  try {
                    const res = await lspClient.configure(lspCmdInput);
                    if (res.status) {
                      onLspStatusChange?.(res.status);
                      onNotify(`LSP connected (${res.status.transport}, ${res.status.indexedFiles} files)`);
                    }
                  } finally {
                    setLspBusy(false);
                  }
                }}
                className="h-[26px] px-2 rounded border text-[11px] font-medium cursor-pointer hover:bg-[var(--bg-surface-3)] flex items-center gap-1 shrink-0"
                style={{
                  borderColor: "var(--border-strong)",
                  color: "var(--accent-primary)",
                }}
                title="Connect or restart External Abuya LSP server"
              >
                <RefreshCw className={`w-3 h-3 ${lspBusy ? "animate-spin" : ""}`} />
                <span>Connect</span>
              </button>
            </div>
            {lspStatus?.lastError && (
              <div className="text-[10px] font-mono-code text-[var(--status-warn)] truncate" title={lspStatus.lastError}>
                {lspStatus.lastError}
              </div>
            )}
          </div>

          {/* Shortcut Search */}
          <div
            className="p-2 border-b space-y-1.5 shrink-0"
            style={{ borderColor: "var(--border-hairline)" }}
          >
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
            <Keyboard className="w-3 h-3" />
            <span>Keyboard Shortcuts</span>
          </span>
          <span className="text-[10px] font-mono-code text-[var(--text-muted)]">
            {filteredCommands.length}/{commands.length}
          </span>
        </div>
        <div
          className="flex items-center gap-1.5 px-2 h-[26px] rounded border"
          style={{
            backgroundColor: "var(--bg-surface-2)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <Search className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter commands or keys..."
            className="w-full bg-transparent text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Clear shortcut filter"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        {recordingId && (
          <div
            className="px-2 py-1 rounded border text-[10.5px] font-mono-code"
            style={{
              backgroundColor: "var(--accent-subtle)",
              borderColor: "var(--accent-primary)",
              color: "var(--accent-primary)",
            }}
          >
            {recordingNote || "Press key combo (e.g. Ctrl+Shift+K) · Esc cancel · Backspace clear"}
          </div>
        )}
      </div>

      {/* Command Keybindings List */}
      <div className="flex-1 overflow-y-auto divide-y min-h-0" style={{ borderColor: "var(--border-hairline)" }}>
        {filteredCommands.length === 0 ? (
          <div className="p-4 text-center text-xs text-[var(--text-muted)]">
            No matching commands found.
          </div>
        ) : (
          filteredCommands.map((cmd) => {
            const isRecording = recordingId === cmd.id;
            const currentShortcut = cmd.shortcut ?? "";
            const norm = normalizeShortcutString(currentShortcut);
            const conflictTitles = norm ? (shortcutUsage.get(norm) ?? []).filter((t) => t !== cmd.title) : [];
            const isModified = Object.prototype.hasOwnProperty.call(overrides, cmd.id);
            const defaultVal = DEFAULT_COMMAND_SHORTCUTS[cmd.id] ?? "";

            return (
              <div
                key={cmd.id}
                className="px-2.5 py-2 space-y-1.5 hover:bg-[var(--bg-surface-2)] transition-colors"
                style={{ borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-medium text-[var(--text-primary)] leading-snug">
                      {cmd.title}
                    </div>
                    <div className="text-[10px] font-mono-code text-[var(--text-muted)] flex items-center gap-1.5">
                      <span className="text-[var(--accent-primary)]">{cmd.category}</span>
                      <span>·</span>
                      <span className="truncate">{cmd.id}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRecordingNote(null);
                      setRecordingId((curr) => (curr === cmd.id ? null : cmd.id));
                    }}
                    className="px-2 py-0.5 rounded border text-[11px] font-mono-code cursor-pointer transition-colors truncate"
                    style={{
                      backgroundColor: isRecording ? "var(--accent-subtle)" : "var(--bg-canvas)",
                      borderColor: isRecording
                        ? "var(--accent-primary)"
                        : conflictTitles.length > 0
                          ? "var(--status-warn)"
                          : isModified
                            ? "rgba(20, 184, 166, 0.45)"
                            : "var(--border-strong)",
                      color: isRecording
                        ? "var(--accent-primary)"
                        : currentShortcut
                          ? "var(--text-primary)"
                          : "var(--text-muted)",
                    }}
                    title="Click to record a new keyboard shortcut"
                  >
                    {isRecording ? "Listening…" : currentShortcut || "Unassigned — click to bind"}
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {isRecording && (
                      <button
                        type="button"
                        onClick={() => {
                          setRecordingId(null);
                          setRecordingNote(null);
                        }}
                        className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--accent-primary)] cursor-pointer"
                        title="Done / Cancel recording"
                        aria-label="Cancel shortcut recording"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                    )}
                    {currentShortcut && (
                      <button
                        type="button"
                        onClick={() => onSetShortcut(cmd.id, "")}
                        className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--status-error)] cursor-pointer"
                        title="Clear shortcut"
                        aria-label={`Clear shortcut for ${cmd.title}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    {isModified && currentShortcut !== defaultVal && (
                      <button
                        type="button"
                        onClick={() => onResetShortcut(cmd.id)}
                        className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-muted)] hover:text-[var(--accent-primary)] cursor-pointer"
                        title={defaultVal ? `Reset to default (${defaultVal})` : "Reset to unassigned"}
                        aria-label={`Reset shortcut for ${cmd.title}`}
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {conflictTitles.length > 0 && (
                  <div className="flex items-center gap-1 text-[10px] text-[var(--status-warn)]">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span className="truncate">Conflicts with: {conflictTitles.join(", ")}</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
        </>
      )}
    </div>
  );
};
