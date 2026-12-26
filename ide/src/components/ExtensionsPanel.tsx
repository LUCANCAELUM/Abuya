import React, { useCallback, useEffect, useState } from "react";
import { Blocks, Check, Download, Layers, Palette, Search, Star, Trash2, Globe } from "lucide-react";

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
  installedAt?: string;
}

interface MarketplaceItem {
  id: string;
  name: string;
  version: string;
  publisher: string;
  description: string;
  downloads: number;
  rating: number;
  category: string;
}

interface ExtensionsPanelProps {
  activeTheme: string;
  onSelectTheme: (themeId: string) => void;
}

export const ExtensionsPanel: React.FC<ExtensionsPanelProps> = ({ activeTheme, onSelectTheme }) => {
  const [subTab, setSubTab] = useState<"market" | "installed" | "themes">("market");
  const [themes, setThemes] = useState<ThemeOption[]>([]);
  const [installed, setInstalled] = useState<InstalledExtension[]>([]);
  const [catalog, setCatalog] = useState<MarketplaceItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [extUrl, setExtUrl] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [pluginsRes, marketRes] = await Promise.all([
        fetch("/api/ide/plugins"),
        fetch("/api/ide/marketplace"),
      ]);
      if (pluginsRes.ok) {
        const j = await pluginsRes.json();
        setThemes(Array.isArray(j.themes) ? j.themes : []);
        setInstalled(Array.isArray(j.installed) ? j.installed : []);
      }
      if (marketRes.ok) {
        const j = await marketRes.json();
        setCatalog(Array.isArray(j.catalog) ? j.catalog : []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleInstallItem = async (item: MarketplaceItem) => {
    const r = await fetch("/api/ide/extensions/install-local", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: item.name,
        manifest: { id: item.id, name: item.name, version: item.version, publisher: item.publisher },
      }),
    });
    const j = await r.json();
    if (j.ok) {
      setNotice(`Installed ${item.name}`);
      await loadData();
    } else {
      setNotice(j.error || "Installation failed");
    }
  };

  const handleUninstall = async (id: string) => {
    const r = await fetch("/api/ide/extensions/uninstall", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const j = await r.json();
    if (j.ok) {
      setNotice(`Uninstalled extension`);
      await loadData();
    } else {
      setNotice(j.error || "Uninstall failed");
    }
  };

  const handleRateItem = async (id: string, stars: number) => {
    await fetch("/api/ide/extensions/rate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, rating: stars }),
    });
    setCatalog((prev) =>
      prev.map((it) => (it.id === id ? { ...it, rating: Number(((it.rating + stars) / 2).toFixed(1)) } : it)),
    );
    setNotice(`Rated ${stars} stars! Thank you.`);
    setTimeout(() => setNotice(null), 2000);
  };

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
      await loadData();
    } else {
      setNotice(j.error || "Install failed");
    }
  };

  const filteredCatalog = catalog.filter((item) => {
    const matchesCategory = selectedCategory === "All" || item.category === selectedCategory;
    const matchesQuery =
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.publisher.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesQuery;
  });

  const categories = ["All", "Bioinformatics", "AI", "Plugins", "Themes"];
  const installedIds = new Set(installed.map((i) => i.id));

  return (
    <div data-testid="extensions-panel" className="flex h-full flex-col overflow-hidden text-xs">
      {/* Header & Subtabs */}
      <div className="border-b border-[#1F242D] bg-[#101318] px-3 py-2 space-y-2">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-200">
          <span className="inline-flex items-center gap-1.5 uppercase tracking-wide">
            <Blocks size={13} className="text-[#2DD4BF]" />
            <span>Extension Marketplace</span>
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            {installed.length} installed
          </span>
        </div>

        <div className="flex items-center gap-1 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setSubTab("market")}
            className={`rounded px-2.5 py-1 transition ${
              subTab === "market"
                ? "bg-[#2DD4BF]/15 font-semibold text-[#2DD4BF] ring-1 ring-[#2DD4BF]/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Marketplace ({catalog.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("installed")}
            className={`rounded px-2.5 py-1 transition ${
              subTab === "installed"
                ? "bg-[#2DD4BF]/15 font-semibold text-[#2DD4BF] ring-1 ring-[#2DD4BF]/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Installed ({installed.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("themes")}
            className={`rounded px-2.5 py-1 transition ${
              subTab === "themes"
                ? "bg-[#2DD4BF]/15 font-semibold text-[#2DD4BF] ring-1 ring-[#2DD4BF]/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Themes ({themes.length})
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2.5 space-y-3">
        {notice && (
          <div className="rounded border border-[#2DD4BF]/40 bg-[#161A21] px-2.5 py-1.5 font-mono text-[10px] text-[#2DD4BF]">
            {notice}
          </div>
        )}

        {/* SUBTAB 1: MARKETPLACE CATALOG */}
        {subTab === "market" && (
          <div className="space-y-2.5">
            {/* Search & Category Filter */}
            <div className="space-y-1.5">
              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-2.5 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search community plugins, themes, AI..."
                  className="w-full rounded border border-[#1F242D] bg-[#0A0D12] py-1.5 pl-8 pr-2 font-mono text-[10px] text-slate-200 placeholder-slate-500 focus:border-[#2DD4BF] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                      selectedCategory === cat
                        ? "border-[#2DD4BF]/60 bg-[#161A21] font-medium text-[#2DD4BF]"
                        : "border-[#1F242D] bg-[#0A0D12] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Catalog List */}
            <div className="space-y-2">
              {filteredCatalog.map((item) => {
                const isInstalled = installedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className="rounded border border-[#1F242D] bg-[#0A0D12] p-2.5 space-y-2 transition hover:border-[#2DD4BF]/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-100">{item.name}</span>
                          <span className="rounded bg-[#161A21] px-1 py-0.2 font-mono text-[9px] text-slate-400">
                            v{item.version}
                          </span>
                        </div>
                        <div className="font-mono text-[9px] text-[#2DD4BF]">{item.publisher}</div>
                      </div>
                      <span className="rounded border border-[#1F242D] bg-[#161A21] px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
                        {item.category}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-relaxed">{item.description}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1F242D]/50 pt-2 font-mono text-[10px]">
                      <div className="flex items-center gap-3 text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Download size={10} className="text-slate-500" />
                          <span>{item.downloads.toLocaleString()}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Star size={10} className="fill-amber-300" />
                          <span>{item.rating.toFixed(1)}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {/* Rating buttons */}
                        <div className="flex items-center gap-0.5">
                          {([1, 2, 3, 4, 5] as const).map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => void handleRateItem(item.id, s)}
                              title={`Rate ${s} stars`}
                              className="text-slate-600 hover:text-amber-400 transition"
                            >
                              ★
                            </button>
                          ))}
                        </div>

                        {isInstalled ? (
                          <button
                            type="button"
                            onClick={() => void handleUninstall(item.id)}
                            className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 font-mono text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 size={10} />
                            <span>Uninstall</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleInstallItem(item)}
                            className="inline-flex items-center gap-1 rounded bg-[#2DD4BF] px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-950 hover:bg-teal-300"
                          >
                            <Download size={10} />
                            <span>Install</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Custom URL Installer */}
            <div className="rounded border border-[#1F242D] bg-[#0A0D12] p-2.5 space-y-1.5">
              <div className="text-[10px] font-semibold text-slate-400 uppercase">Install from Manifest URL</div>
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
                  <Globe size={11} />
                  <span>Install via HTTPS URL</span>
                </button>
              </form>
            </div>
          </div>
        )}

        {/* SUBTAB 2: INSTALLED EXTENSIONS */}
        {subTab === "installed" && (
          <div className="space-y-2">
            {installed.length === 0 ? (
              <div className="rounded border border-dashed border-[#1F242D] bg-[#0A0D12] p-6 text-center text-slate-400 space-y-2">
                <p>No community extensions installed yet.</p>
                <button
                  type="button"
                  onClick={() => setSubTab("market")}
                  className="rounded bg-[#2DD4BF] px-3 py-1 font-semibold text-slate-950"
                >
                  Browse Marketplace
                </button>
              </div>
            ) : (
              installed.map((ext) => (
                <div
                  key={ext.id}
                  className="flex items-center justify-between rounded border border-[#1F242D] bg-[#0A0D12] p-2.5 font-mono text-[10px]"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-200">{ext.name}</div>
                    <div className="text-slate-500">v{ext.version} · {ext.source}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleUninstall(ext.id)}
                    className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 size={10} />
                    <span>Uninstall</span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* SUBTAB 3: THEMES */}
        {subTab === "themes" && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">Studio Editor Themes</div>
            {themes.map((th) => {
              const active = activeTheme === th.id;
              return (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => onSelectTheme(th.id)}
                  className={`flex w-full items-center justify-between rounded border px-2.5 py-2 text-left transition ${
                    active
                      ? "border-[#2DD4BF]/50 bg-[#161A21] text-[#2DD4BF]"
                      : "border-[#1F242D] bg-[#0A0D12] text-slate-300 hover:border-slate-600"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-white/20 shadow"
                      style={{ backgroundColor: th.accent }}
                    />
                    <span className="font-semibold">{th.name}</span>
                  </span>
                  {active && <Check size={12} />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
