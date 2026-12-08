import React from "react";
import {
  Play,
  Hammer,
  CheckCircle2,
  Columns2,
  PanelRight,
  Command,
  Sparkles,
  PanelBottom,
  FlaskConical,
  Download,
} from "lucide-react";
import type { AbuyaTomlInfo, CompileTargetOption } from "../types";
import { AbuyaHyper3DLogo } from "./three/AbuyaHyper3DLogo";
import type { AbuyaLogoFinish, AbuyaTelemetryStatus } from "./three/abuyaLogoGeometry";

interface TitleBarProps {
  rootName: string;
  abuyaToml: AbuyaTomlInfo | null;
  target: CompileTargetOption;
  onTargetChange: (t: CompileTargetOption) => void;
  onRun: () => void;
  onBuild: () => void;
  onCheck: () => void;
  onFormat: () => void;
  onSplitEditor: () => void;
  splitActive: boolean;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  bottomOpen: boolean;
  onToggleBottom: () => void;
  onOpenCommandPalette: () => void;
  onOpenLogoShowcase: () => void;
  onOpenInstallModal?: () => void;
  logoFinish: AbuyaLogoFinish;
  telemetryStatus: AbuyaTelemetryStatus;
  complexity: number;
  showcaseOpen: boolean;
  playgroundOpen: boolean;
  onTogglePlayground: () => void;
  isBusy: boolean;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  rootName,
  abuyaToml,
  target,
  onTargetChange,
  onRun,
  onBuild,
  onCheck,
  onFormat,
  onSplitEditor,
  splitActive,
  inspectorOpen,
  onToggleInspector,
  bottomOpen,
  onToggleBottom,
  onOpenCommandPalette,
  onOpenLogoShowcase,
  onOpenInstallModal,
  logoFinish,
  telemetryStatus,
  complexity,
  showcaseOpen,
  playgroundOpen,
  onTogglePlayground,
  isBusy,
}) => {
  return (
    <header
      className="h-[38px] shrink-0 flex items-center justify-between px-3 border-b select-none"
      style={{
        backgroundColor: "var(--bg-surface-1)",
        borderColor: "var(--border-hairline)",
      }}
    >
      {/* Left: Brand identity + live rotating Hyper-3D logo */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenLogoShowcase}
          className="group flex items-center gap-2 px-1.5 py-0.5 -ml-1.5 rounded border border-transparent hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)] transition-colors cursor-pointer"
          title="Open Hyper-3D Abuya Emblem Studio (Ctrl+Shift+L)"
        >
          <span className="font-display font-semibold text-[13px] tracking-tight whitespace-nowrap text-[var(--text-primary)]">
            Abuya Studio
          </span>
          <div className="w-[30px] h-[30px] shrink-0 pointer-events-none">
            <AbuyaHyper3DLogo
              finish={logoFinish}
              telemetryStatus={telemetryStatus}
              complexity={complexity}
              autoRotate
              showPlinth={false}
              interactive={false}
              badge
              paused={showcaseOpen}
            />
          </div>
        </button>
        <span className="text-[var(--text-muted)] text-xs" aria-hidden="true">
          /
        </span>
        <span className="text-xs text-[var(--text-secondary)] truncate whitespace-nowrap">
          {abuyaToml?.name || rootName}
        </span>
        {abuyaToml && (
          <span className="text-[11px] font-mono-code text-[var(--text-muted)] whitespace-nowrap hidden sm:inline">
            v{abuyaToml.version}
          </span>
        )}
      </div>

      {/* Center: Quick Command Launcher */}
      <button
        type="button"
        onClick={onOpenCommandPalette}
        className="hidden md:flex items-center justify-between gap-6 px-3 h-[26px] min-w-[240px] max-w-[340px] rounded border text-xs transition-colors cursor-pointer whitespace-nowrap"
        style={{
          backgroundColor: "var(--bg-surface-2)",
          borderColor: "var(--border-hairline)",
          color: "var(--text-secondary)",
        }}
        title="Command Palette (Ctrl/Cmd + Shift + P)"
      >
        <span className="flex items-center gap-1.5">
          <Command className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <span>Search files or run command</span>
        </span>
        <span className="font-mono-code text-[11px] text-[var(--text-muted)]">Ctrl+Shift+P</span>
      </button>

      {/* Right: Compiler actions & Layout toggles */}
      <div className="flex items-center gap-1.5 shrink-0">
        <select
          aria-label="Compilation Target"
          value={target}
          onChange={(e) => onTargetChange(e.target.value as CompileTargetOption)}
          className="h-[26px] px-2 rounded border text-xs font-mono-code cursor-pointer focus:outline-none"
          style={{
            backgroundColor: "var(--bg-surface-2)",
            borderColor: "var(--border-hairline)",
            color: "var(--text-primary)",
          }}
        >
          <option value="vm">Target: .abyc VM</option>
          <option value="wasm">Target: WASM</option>
          <option value="llvm">Target: LLVM IR</option>
          <option value="all">Target: All Backends</option>
        </select>

        <button
          type="button"
          onClick={onCheck}
          disabled={isBusy}
          className="h-[26px] px-2.5 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 hover:bg-[var(--bg-surface-3)]"
          style={{
            backgroundColor: "var(--bg-surface-2)",
            borderColor: "var(--border-hairline)",
            color: "var(--text-primary)",
          }}
          title="Type & Ownership Check (abuya rang)"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
          <span className="hidden lg:inline">Check</span>
        </button>

        <button
          type="button"
          onClick={onFormat}
          className="h-[26px] px-2 rounded border text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap hover:bg-[var(--bg-surface-3)]"
          style={{
            backgroundColor: "var(--bg-surface-2)",
            borderColor: "var(--border-hairline)",
            color: "var(--text-secondary)",
          }}
          title="Format Active File (abuya chan)"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Format</span>
        </button>

        <button
          type="button"
          onClick={onBuild}
          disabled={isBusy}
          className="h-[26px] px-2.5 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 hover:bg-[var(--bg-surface-3)]"
          style={{
            backgroundColor: "var(--bg-surface-2)",
            borderColor: "var(--border-hairline)",
            color: "var(--text-primary)",
          }}
          title="Build Target Artifact (abuya ger)"
        >
          <Hammer className="w-3.5 h-3.5 text-[var(--status-warn)]" />
          <span>Build</span>
        </button>

        <button
          type="button"
          onClick={onRun}
          disabled={isBusy}
          className="h-[26px] px-3 rounded text-xs font-semibold flex items-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap disabled:opacity-50"
          style={{
            backgroundColor: "var(--accent-primary)",
            color: "#061110",
          }}
          title="Compile & Run on Register VM (Ctrl/Cmd + Enter)"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Run</span>
        </button>

        <div className="w-px h-4 mx-1" style={{ backgroundColor: "var(--border-hairline)" }} />

        <button
          type="button"
          onClick={onTogglePlayground}
          className="h-[26px] px-2 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          style={{
            backgroundColor: playgroundOpen ? "var(--accent-subtle)" : "var(--bg-surface-2)",
            borderColor: playgroundOpen ? "var(--accent-primary)" : "var(--border-hairline)",
            color: playgroundOpen ? "var(--accent-primary)" : "var(--text-secondary)",
          }}
          title="Toggle Interactive Abuya Playground (Ctrl+Shift+Y)"
        >
          <FlaskConical className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Playground</span>
        </button>

        {onOpenInstallModal && (
          <button
            type="button"
            onClick={onOpenInstallModal}
            className="h-[26px] px-2 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: "var(--bg-surface-2)",
              borderColor: "var(--border-hairline)",
              color: "var(--text-secondary)",
            }}
            title="Install Abuya Studio on Windows, MacBook, or Linux laptop"
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            <span className="hidden md:inline">Install App</span>
          </button>
        )}

        <button
          type="button"
          onClick={onSplitEditor}
          className="w-[26px] h-[26px] rounded flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: splitActive ? "var(--accent-subtle)" : "transparent",
            color: splitActive ? "var(--accent-primary)" : "var(--text-secondary)",
          }}
          title="Toggle Split Editor Group"
          aria-label="Toggle Split Editor Group"
        >
          <Columns2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleBottom}
          className="w-[26px] h-[26px] rounded flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: bottomOpen ? "var(--accent-subtle)" : "transparent",
            color: bottomOpen ? "var(--accent-primary)" : "var(--text-secondary)",
          }}
          title="Toggle Terminal & Build Console"
          aria-label="Toggle Terminal & Build Console"
        >
          <PanelBottom className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleInspector}
          className="h-[26px] px-2 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          style={{
            backgroundColor: inspectorOpen ? "var(--accent-subtle)" : "var(--bg-surface-2)",
            borderColor: inspectorOpen ? "var(--accent-primary)" : "var(--border-hairline)",
            color: inspectorOpen ? "var(--accent-primary)" : "var(--text-secondary)",
          }}
          title="Toggle Live Compiler Pipeline Inspector"
        >
          <PanelRight className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Pipeline</span>
        </button>
      </div>
    </header>
  );
};
