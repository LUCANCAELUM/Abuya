import React from "react";
import { Files, Search, GitBranch, Puzzle, Cpu, FlaskConical, Settings, GraduationCap } from "lucide-react";

export type SidebarTab = "explorer" | "search" | "git" | "plugins" | "education" | "settings" | string;

interface ActivityRailProps {
  activeSidebar: SidebarTab | null;
  onSelectSidebar: (tab: SidebarTab) => void;
  pluginPanels: Array<{ id: string; title: string }>;
  gitChangeCount: number;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  playgroundOpen: boolean;
  onTogglePlayground: () => void;
}

export const ActivityRail: React.FC<ActivityRailProps> = ({
  activeSidebar,
  onSelectSidebar,
  pluginPanels,
  gitChangeCount,
  inspectorOpen,
  onToggleInspector,
  playgroundOpen,
  onTogglePlayground,
}) => {
  const baseItems: Array<{ id: SidebarTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: "explorer", label: "File Explorer (Wang Gikmoko)", icon: <Files className="w-[18px] h-[18px]" /> },
    { id: "education", label: "Puonjruok Abuya (Educational Hub)", icon: <GraduationCap className="w-[18px] h-[18px]" /> },
    { id: "search", label: "Global Search & Replace (Manyo)", icon: <Search className="w-[18px] h-[18px]" /> },
    {
      id: "git",
      label: "Source Control (Git)",
      icon: <GitBranch className="w-[18px] h-[18px]" />,
      badge: gitChangeCount > 0 ? gitChangeCount : undefined,
    },
    { id: "plugins", label: "Extensions & Plugins (Gik Medo)", icon: <Puzzle className="w-[18px] h-[18px]" /> },
  ];

  return (
    <aside
      className="w-[44px] shrink-0 flex flex-col items-center justify-between py-2 border-r select-none"
      style={{
        backgroundColor: "var(--bg-surface-1)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div className="flex flex-col items-center gap-1 w-full">
        {baseItems.map((item) => {
          const active = activeSidebar === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSidebar(item.id)}
              className="relative w-[34px] h-[34px] rounded flex items-center justify-center transition-colors cursor-pointer"
              style={{
                backgroundColor: active ? "var(--bg-surface-3)" : "transparent",
                color: active ? "var(--text-primary)" : "var(--text-muted)",
              }}
              title={item.label}
              aria-label={item.label}
            >
              {active && (
                <span
                  className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r"
                  style={{ backgroundColor: "var(--accent-primary)" }}
                />
              )}
              {item.icon}
              {item.badge !== undefined && (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 rounded-full text-[9px] font-mono-code font-semibold flex items-center justify-center"
                  style={{ backgroundColor: "var(--accent-primary)", color: "#061110" }}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {pluginPanels.length > 0 && (
          <div className="w-5 h-px my-1" style={{ backgroundColor: "var(--border-hairline)" }} />
        )}

        {pluginPanels.map((p) => {
          const panelKey = `plugin:${p.id}`;
          const active = activeSidebar === panelKey;
          return (
            <button
              key={panelKey}
              type="button"
              onClick={() => onSelectSidebar(panelKey)}
              className="relative w-[34px] h-[34px] rounded flex items-center justify-center transition-colors cursor-pointer text-[11px] font-mono-code font-semibold"
              style={{
                backgroundColor: active ? "var(--bg-surface-3)" : "transparent",
                color: active ? "var(--accent-primary)" : "var(--text-muted)",
              }}
              title={`Plugin Panel: ${p.title}`}
              aria-label={p.title}
            >
              {p.title.slice(0, 2).toUpperCase()}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onTogglePlayground}
          className="w-[34px] h-[34px] rounded flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: playgroundOpen ? "var(--accent-subtle)" : "transparent",
            color: playgroundOpen ? "var(--accent-primary)" : "var(--text-muted)",
          }}
          title="Interactive Playground (Ctrl+Shift+Y)"
          aria-label="Interactive Playground"
        >
          <FlaskConical className="w-[18px] h-[18px]" />
        </button>

        <button
          type="button"
          onClick={onToggleInspector}
          className="w-[34px] h-[34px] rounded flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: inspectorOpen ? "var(--accent-subtle)" : "transparent",
            color: inspectorOpen ? "var(--accent-primary)" : "var(--text-muted)",
          }}
          title="Live Compiler Pipeline Inspector"
          aria-label="Live Compiler Pipeline Inspector"
        >
          <Cpu className="w-[18px] h-[18px]" />
        </button>

        <button
          type="button"
          onClick={() => onSelectSidebar("settings")}
          className="relative w-[34px] h-[34px] rounded flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: activeSidebar === "settings" ? "var(--bg-surface-3)" : "transparent",
            color: activeSidebar === "settings" ? "var(--accent-primary)" : "var(--text-muted)",
          }}
          title="Settings & Keyboard Shortcuts"
          aria-label="Settings & Keyboard Shortcuts"
        >
          {activeSidebar === "settings" && (
            <span
              className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r"
              style={{ backgroundColor: "var(--accent-primary)" }}
            />
          )}
          <Settings className="w-[18px] h-[18px]" />
        </button>
      </div>
    </aside>
  );
};
