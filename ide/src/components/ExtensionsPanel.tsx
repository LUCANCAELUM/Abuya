import React, { useCallback, useEffect, useState } from "react";
import { Blocks, Check, Download, Palette } from "lucide-react";

interface ThemeOption {
  id: string;
  name: string;
  accent: string;
  bg: string;
}

interface InstalledExtension {
  id: string;
  name: string;
  version: string;
  source: string;
}

interface ExtensionsPanelProps {
  activeTheme: string;
  onSelectTheme: (themeId: string) => void;
}

export const ExtensionsPanel: React.FC<ExtensionsPanelProps> = ({ activeTheme, onSelectTheme }) => {
  const [themes, setThemes] = useState<ThemeOption[]>([]);
  const [installed, setInstalled] = useState<InstalledExtension[]>([]);
  const [extUrl, setExtUrl] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const loadPlugins = useCallback(async () => {
    try {
      const r = await fetch("/api/ide/plugins");
      if (r.ok) {
        const j = await r.json();
        setThemes(Array.isArray(j.themes) ? j.themes : []);
        setInstalled(Array.isArray(j.installed) ? j.installed : []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  const handleInstallUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extUrl.trim()) return;
    const r = await fetch("/api/ide/extensions/install-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: extUrl.trim() }),
    });
    const j = await r.json();
    if (j.ok) {
      setNotice(`Installed ${j.extension.name}`);
      setExtUrl("");
      await loadPlugins();
    } else {
      setNotice(j.error || "Install failed");
    }
  };

  return (
    <div data-testid="extensions-panel" className="flex h-full flex-col overflow-hidden text-xs">
      <div className="flex items-center gap-1.5 border-b border-[#1F242D] px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-300 uppercase">
        <Blocks size={13} className="text-[#2DD4BF]" />
        <span>Extensions & Themes</span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2.5 space-y-3">
        <section className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-400 uppercase">
            <Palette size={11} />
            <span>Studio Editor Themes</span>
          </div>
          {themes.map((th) => {
            const active = activeTheme === th.id;
            return (
              <button
                key={th.id}
                type="button"
                onClick={() => onSelectTheme(th.id)}
                className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left transition ${
                  active
                    ? "border-[#2DD4BF]/50 bg-[#161A21] text-[#2DD4BF]"
                    : "border-[#1F242D] bg-[#0A0D12] text-slate-300 hover:border-slate-600"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full border border-white/20"
                    style={{ backgroundColor: th.accent }}
                  />
                  <span>{th.name}</span>
                </span>
                {active && <Check size={12} />}
              </button>
            );
          })}
        </section>

        <section className="space-y-1.5 rounded border border-[#1F242D] bg-[#0A0D12] p-2.5">
          <div className="text-[10px] font-semibold text-slate-400 uppercase">Install Extension URL</div>
          <form onSubmit={handleInstallUrl} className="space-y-1.5">
            <input
              type="url"
              value={extUrl}
              onChange={(e) => setExtUrl(e.target.value)}
              placeholder="https://.../extension.json"
              className="w-full rounded border border-[#1F242D] bg-[#101318] px-2 py-1 font-mono text-[10px] text-slate-200 placeholder-slate-500"
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1 rounded border border-[#1F242D] bg-[#161A21] px-2 py-1 text-[11px] text-slate-200 hover:border-[#2DD4BF]/40"
            >
              <Download size={11} />
              <span>Install Manifest</span>
            </button>
          </form>
          {notice && <div className="font-mono text-[10px] text-[#2DD4BF]">{notice}</div>}
        </section>

        {installed.length > 0 && (
          <section className="space-y-1">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">
              Installed ({installed.length})
            </div>
            {installed.map((ext) => (
              <div
                key={ext.id}
                className="rounded border border-[#1F242D] bg-[#0A0D12] px-2.5 py-1.5 font-mono text-[10px]"
              >
                <div className="text-slate-200">{ext.name}</div>
                <div className="text-slate-500">v{ext.version}</div>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
};
