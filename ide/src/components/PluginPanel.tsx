import React from "react";
import { Puzzle, RefreshCw, Play } from "lucide-react";
import type { PluginHostSnapshot } from "../state/pluginManager";
import type { ThemeId } from "../types";

interface PluginPanelProps {
  snapshot: PluginHostSnapshot;
  activeTheme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  onReloadPlugins: () => void;
  onRunPluginCommand: (cmdId: string) => void;
  focusedPluginPanelId?: string | null;
}

export const PluginPanel: React.FC<PluginPanelProps> = ({
  snapshot,
  activeTheme,
  onSelectTheme,
  onReloadPlugins,
  onRunPluginCommand,
  focusedPluginPanelId,
}) => {
  const customPanel = focusedPluginPanelId
    ? snapshot.panels.find((p) => p.id === focusedPluginPanelId)
    : null;

  return (
    <div className="flex flex-col h-full">
      <div
        className="h-[34px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)] truncate">
          {customPanel ? customPanel.title.toUpperCase() : "PLUGINS & THEMES"}
        </span>
        <button
          type="button"
          onClick={onReloadPlugins}
          className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-secondary)] cursor-pointer"
          title="Reload Plugins from ~/.abuya-ide/plugins/"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Contributed Plugin Sidebar Panel */}
        {customPanel && (
          <div className="space-y-2.5">
            <p className="text-xs text-[var(--text-secondary)]">{customPanel.description}</p>
            {customPanel.data?.summary && (
              <div className="text-[11px] font-mono-code text-[var(--accent-primary)]">
                {customPanel.data.summary}
              </div>
            )}
            {customPanel.data?.items && (
              <div
                className="rounded border divide-y"
                style={{
                  backgroundColor: "var(--bg-surface-2)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                {customPanel.data.items.map((item) => (
                  <div
                    key={item.label}
                    className="px-2.5 py-1.5 flex items-center justify-between text-xs"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <span className="text-[var(--text-secondary)]">{item.label}</span>
                    <span className="font-mono-code font-medium text-[var(--text-primary)]">{item.value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Theme Switcher (Core + Plugin-contributed) */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">UI & SYNTAX THEME</div>
          <div className="space-y-1">
            {[
              { id: "obsidian" as ThemeId, label: "Obsidian (Core)" },
              { id: "daylight" as ThemeId, label: "Daylight (Core)" },
              ...snapshot.themes
                .filter((t) => t.id !== "obsidian" && t.id !== "daylight")
                .map((t) => ({ id: t.id as ThemeId, label: t.label })),
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTheme(t.id)}
                className="w-full px-2.5 py-1.5 rounded border text-left text-xs cursor-pointer transition-colors"
                style={{
                  backgroundColor: activeTheme === t.id ? "var(--accent-subtle)" : "var(--bg-surface-2)",
                  borderColor: activeTheme === t.id ? "var(--accent-primary)" : "var(--border-hairline)",
                  color: activeTheme === t.id ? "var(--accent-primary)" : "var(--text-primary)",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Installed Plugins */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">
            LOADED FROM {snapshot.pluginDir}
          </div>
          {snapshot.plugins.map((pl) => (
            <div
              key={pl.id}
              className="p-2.5 rounded border space-y-1.5"
              style={{
                backgroundColor: "var(--bg-surface-2)",
                borderColor: "var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Puzzle className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                  <span className="text-xs font-semibold text-[var(--text-primary)] truncate">{pl.name}</span>
                </div>
                <span className="text-[10.5px] font-mono-code text-[var(--text-muted)]">v{pl.version}</span>
              </div>
              <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed m-0">{pl.description}</p>
              {pl.error && <p className="text-[11px] text-[var(--status-error)] m-0">{pl.error}</p>}
            </div>
          ))}
        </div>

        {/* Plugin Commands */}
        {snapshot.commands.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">PLUGIN COMMANDS</div>
            {snapshot.commands.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onRunPluginCommand(c.id)}
                className="w-full px-2.5 py-1.5 rounded border flex items-center justify-between text-xs cursor-pointer hover:bg-[var(--bg-surface-3)]"
                style={{
                  backgroundColor: "var(--bg-surface-2)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              >
                <span className="truncate">{c.title}</span>
                <Play className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Hook Activity Log */}
        {snapshot.logs.length > 0 && (
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-[var(--text-muted)]">LIFECYCLE HOOK LOG</div>
            <div
              className="p-2 rounded border font-mono-code text-[10.5px] space-y-1 max-h-36 overflow-y-auto"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-hairline)",
                color: "var(--text-secondary)",
              }}
            >
              {snapshot.logs.map((l, i) => (
                <div key={i} className="break-words">
                  {l}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
