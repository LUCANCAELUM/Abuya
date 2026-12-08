import React, { useRef, useState } from "react";
import {
  Puzzle,
  RefreshCw,
  Play,
  Globe,
  HardDriveUpload,
  Palette,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { pluginManager, type PluginHostSnapshot } from "../state/pluginManager";
import type { ThemeId } from "../types";

interface PluginPanelProps {
  snapshot: PluginHostSnapshot;
  activeTheme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  onReloadPlugins: () => void;
  onRunPluginCommand: (cmdId: string) => void;
  onNotify?: (msg: string) => void;
  focusedPluginPanelId?: string | null;
}

export const PluginPanel: React.FC<PluginPanelProps> = ({
  snapshot,
  activeTheme,
  onSelectTheme,
  onReloadPlugins,
  onRunPluginCommand,
  onNotify = () => {},
  focusedPluginPanelId,
}) => {
  const customPanel = focusedPluginPanelId
    ? snapshot.panels.find((p) => p.id === focusedPluginPanelId)
    : null;

  const [urlInput, setUrlInput] = useState("");
  const [installKind, setInstallKind] = useState<"auto" | "theme" | "plugin">("auto");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const localFileRef = useRef<HTMLInputElement | null>(null);

  const handleInstallUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await pluginManager.installFromUrl(urlInput.trim(), installKind);
      setUrlInput("");
      setStatusMsg({ type: "ok", text: res.message });
      onNotify(res.message);
      if (res.installedThemes.length > 0) {
        onSelectTheme(res.installedThemes[0].id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg({ type: "err", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleLocalUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await pluginManager.installFromLocalFiles(files, installKind);
      setStatusMsg({ type: "ok", text: res.message });
      onNotify(res.message);
      if (res.installedThemes.length > 0) {
        onSelectTheme(res.installedThemes[0].id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg({ type: "err", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleUninstallTheme = async (id: string, label: string) => {
    try {
      await pluginManager.uninstallTheme(id);
      if (activeTheme === id) {
        onSelectTheme("obsidian");
      }
      setStatusMsg({ type: "ok", text: `Removed theme "${label}".` });
      onNotify(`Removed theme "${label}".`);
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleUninstallPlugin = async (id: string, name: string) => {
    try {
      await pluginManager.uninstallPlugin(id);
      setStatusMsg({ type: "ok", text: `Uninstalled plugin "${name}".` });
      onNotify(`Uninstalled plugin "${name}".`);
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : String(err) });
    }
  };

  // Deduplicate theme list across core, plugin-contributed, and downloaded custom themes
  const coreThemes: Array<{
    id: string;
    label: string;
    badge: string;
    swatch?: string;
    removable?: boolean;
  }> = [
    { id: "obsidian", label: "Obsidian (Core)", badge: "Core", swatch: "#14b8a6" },
    { id: "daylight", label: "Daylight (Core)", badge: "Core", swatch: "#0d9488" },
  ];

  const mergedThemes = [...coreThemes];
  const seenThemeIds = new Set(coreThemes.map((t) => t.id));

  for (const t of snapshot.customThemes) {
    if (seenThemeIds.has(t.id)) continue;
    seenThemeIds.add(t.id);
    mergedThemes.push({
      id: t.id,
      label: t.label,
      badge: t.isDark ? "Dark" : "Light",
      swatch: t.variables?.["--accent-primary"] || "#14b8a6",
      removable: t.removable,
    });
  }

  for (const t of snapshot.themes) {
    if (seenThemeIds.has(t.id)) continue;
    seenThemeIds.add(t.id);
    mergedThemes.push({
      id: t.id,
      label: t.label,
      badge: "Plugin",
      swatch: "#38bdf8",
    });
  }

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
          title="Reload Plugins & Themes from ~/.abuya-ide/"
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

        {/* Install Themes & Plugins (Internet URL or Laptop Upload) */}
        <div
          className="p-2.5 rounded-lg border space-y-2.5"
          style={{ backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hairline)" }}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] whitespace-nowrap">
              Get Themes & Plugins
            </span>
            <select
              aria-label="Extension type"
              value={installKind}
              onChange={(e) => setInstallKind(e.target.value as "auto" | "theme" | "plugin")}
              className="px-1.5 py-0.5 rounded border text-[10.5px] bg-[var(--bg-canvas)] text-[var(--text-secondary)] focus:outline-none cursor-pointer"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <option value="auto">Auto</option>
              <option value="theme">Theme</option>
              <option value="plugin">Plugin</option>
            </select>
          </div>

          <form onSubmit={(e) => void handleInstallUrl(e)} className="space-y-1.5">
            <label className="text-[10.5px] text-[var(--text-secondary)] flex items-center gap-1">
              <Globe className="w-3 h-3 text-[var(--accent-primary)]" />
              <span>From Internet URL (Theme JSON, .js, GitHub link, or .zip)</span>
            </label>
            <div className="flex items-center gap-1">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://.../theme.json or plugin.zip"
                disabled={busy}
                className="flex-1 min-w-0 h-[28px] px-2 rounded border text-[11px] font-mono-code text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                }}
              />
              <button
                type="submit"
                disabled={busy || !urlInput.trim()}
                className="h-[28px] px-2.5 rounded text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50 shrink-0 flex items-center gap-1"
                style={{ backgroundColor: "var(--accent-primary)" }}
              >
                {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : "Fetch"}
              </button>
            </div>
          </form>

          <div className="pt-1 border-t" style={{ borderColor: "var(--border-hairline)" }}>
            <input
              ref={localFileRef}
              type="file"
              multiple
              accept=".zip,.json,.js,.mjs"
              data-testid="install-extension-file-input"
              className="hidden"
              onChange={(e) => {
                void handleLocalUpload(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => localFileRef.current?.click()}
              className="w-full h-[30px] px-2.5 rounded border flex items-center justify-center gap-1.5 text-[11.5px] font-medium cursor-pointer hover:bg-[var(--bg-surface-3)] transition-colors disabled:opacity-50"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              <HardDriveUpload className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              <span className="truncate">From Laptop (.zip / .json / .js)</span>
            </button>
          </div>

          {statusMsg && (
            <div
              className="p-2 rounded border text-[11px] flex items-start gap-1.5"
              style={{
                backgroundColor:
                  statusMsg.type === "ok" ? "rgba(34, 197, 94, 0.08)" : "rgba(239, 68, 68, 0.08)",
                borderColor:
                  statusMsg.type === "ok" ? "rgba(34, 197, 94, 0.35)" : "rgba(239, 68, 68, 0.35)",
                color: statusMsg.type === "ok" ? "var(--status-ok)" : "var(--status-error)",
              }}
            >
              {statusMsg.type === "ok" ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              )}
              <span className="break-words min-w-0">{statusMsg.text}</span>
            </div>
          )}
        </div>

        {/* Theme Switcher (Core + Downloaded + Plugin-contributed) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
              <Palette className="w-3 h-3" />
              <span>UI & SYNTAX THEMES</span>
            </span>
            <span className="text-[10px] font-mono-code text-[var(--text-muted)]">
              {mergedThemes.length}
            </span>
          </div>
          <div className="space-y-1">
            {mergedThemes.map((t) => (
              <div key={t.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectTheme(t.id)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded border text-left text-xs cursor-pointer transition-colors flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: activeTheme === t.id ? "var(--accent-subtle)" : "var(--bg-surface-2)",
                    borderColor: activeTheme === t.id ? "var(--accent-primary)" : "var(--border-hairline)",
                    color: activeTheme === t.id ? "var(--accent-primary)" : "var(--text-primary)",
                  }}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                      style={{ backgroundColor: t.swatch || "var(--accent-primary)" }}
                    />
                    <span className="truncate">{t.label}</span>
                  </span>
                  <span className="text-[9.5px] font-mono-code text-[var(--text-muted)] shrink-0">
                    {t.badge}
                  </span>
                </button>
                {t.removable && (
                  <button
                    type="button"
                    onClick={() => void handleUninstallTheme(t.id, t.label)}
                    title={`Uninstall theme ${t.label}`}
                    className="p-1.5 rounded border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--status-error)] hover:bg-[var(--bg-surface-2)] cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Installed Plugins */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">
            PLUGINS ({snapshot.plugins.length}) · {snapshot.pluginDir}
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
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10.5px] font-mono-code text-[var(--text-muted)]">v{pl.version}</span>
                  {pl.removable && pl.id !== "sample-complexity-lens" && (
                    <button
                      type="button"
                      onClick={() => void handleUninstallPlugin(pl.id, pl.name)}
                      title={`Uninstall ${pl.name}`}
                      className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--status-error)] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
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
