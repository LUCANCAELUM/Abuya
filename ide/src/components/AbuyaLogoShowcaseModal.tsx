import React, { useEffect, useState } from "react";
import { X, RotateCcw, Eye, EyeOff, Pause, Play, Layers, Sparkles } from "lucide-react";
import { AbuyaHyper3DLogo, type CameraPreset } from "./three/AbuyaHyper3DLogo";
import {
  FINISH_PALETTES,
  type AbuyaLogoFinish,
  type AbuyaTelemetryStatus,
} from "./three/abuyaLogoGeometry";

interface AbuyaLogoShowcaseModalProps {
  open: boolean;
  onClose: () => void;
  telemetryStatus: AbuyaTelemetryStatus;
  complexity: number;
  finish: AbuyaLogoFinish;
  onChangeFinish: (f: AbuyaLogoFinish) => void;
}

const CAMERA_LABELS: Array<{ id: CameraPreset; label: string }> = [
  { id: "hero", label: "Hero" },
  { id: "top", label: "Top Dial" },
  { id: "profile", label: "Profile" },
  { id: "core", label: "Core Macro" },
];

export const AbuyaLogoShowcaseModal: React.FC<AbuyaLogoShowcaseModalProps> = ({
  open,
  onClose,
  telemetryStatus,
  complexity,
  finish,
  onChangeFinish,
}) => {
  const [explode, setExplode] = useState(0);
  const [autoRotate, setAutoRotate] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("hero");
  const [resetNonce, setResetNonce] = useState(0);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (
        e.key.toLowerCase() === "h" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        setControlsCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activePalette = FINISH_PALETTES[finish];
  const statusLabel =
    telemetryStatus === "compiling"
      ? "Compiling IR…"
      : telemetryStatus === "error"
        ? "Diagnostic Alert"
        : telemetryStatus === "ok"
          ? "Verified Build"
          : "Standby Core";

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden select-none"
      style={{
        background:
          "radial-gradient(circle at 50% 42%, #131c27 0%, #0b0e14 58%, #07090d 100%)",
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Abuya Hyper-3D Emblem Studio"
    >
      {/* Top Minimal Corner Chrome */}
      <div className="relative z-10 flex items-center justify-between px-5 py-3.5 pointer-events-none">
        <div className="flex items-center gap-3 pointer-events-auto">
          <div
            className="px-3 py-1.5 rounded-lg border flex items-center gap-2.5"
            style={{
              backgroundColor: "rgba(16, 19, 24, 0.92)",
              borderColor: "var(--border-strong)",
            }}
          >
            <Sparkles className="w-4 h-4" style={{ color: activePalette.accentHex }} />
            <div className="flex flex-col">
              <span className="font-display font-semibold text-xs tracking-wide text-[var(--text-primary)]">
                ABUYA SOVEREIGN LATTICE
              </span>
              <span className="text-[10.5px] font-mono-code text-[var(--text-muted)]">
                {statusLabel} · {complexity} AST/Token Nodes · Drag to orbit, scroll to zoom
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors hover:bg-[var(--bg-surface-3)]"
          style={{
            backgroundColor: "rgba(16, 19, 24, 0.92)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        >
          <X className="w-3.5 h-3.5" />
          <span>Close (Esc)</span>
        </button>
      </div>

      {/* Unobstructed Full-Viewport 3D Stage */}
      <div className="flex-1 min-h-0 relative">
        <AbuyaHyper3DLogo
          finish={finish}
          explode={explode}
          autoRotate={autoRotate}
          telemetryStatus={telemetryStatus}
          complexity={complexity}
          cameraPreset={cameraPreset}
          resetNonce={resetNonce}
          showPlinth
          interactive
        />
      </div>

      {/* Collapsible Bottom Control Dock (zero backdrop-filter over WebGL) */}
      <div
        className="fixed bottom-5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2"
        style={{ maxWidth: "min(760px, calc(100vw - 32px))" }}
      >
        <button
          type="button"
          onClick={() => setControlsCollapsed((v) => !v)}
          className="px-3 py-1 rounded-full border text-[11px] font-mono-code flex items-center gap-1.5 cursor-pointer transition-colors"
          style={{
            backgroundColor: "rgba(16, 19, 24, 0.94)",
            borderColor: "var(--border-strong)",
            color: "var(--text-secondary)",
          }}
          title="Toggle Controls (H)"
        >
          {controlsCollapsed ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
          <span>{controlsCollapsed ? "Show Controls (H)" : "Hide Controls (H)"}</span>
        </button>

        {!controlsCollapsed && (
          <div
            className="w-full px-4 py-3 rounded-xl border flex flex-wrap items-center justify-between gap-4"
            style={{
              backgroundColor: "rgba(16, 19, 24, 0.94)",
              borderColor: "var(--border-strong)",
            }}
          >
            {/* Camera Presets */}
            <div className="flex items-center gap-1">
              {CAMERA_LABELS.map((c) => {
                const active = cameraPreset === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCameraPreset(c.id);
                      setResetNonce((n) => n + 1);
                    }}
                    className="px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active ? "var(--accent-subtle)" : "var(--bg-surface-2)",
                      color: active ? activePalette.accentHex : "var(--text-secondary)",
                    }}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            {/* Exploded Lattice Assembly */}
            <div className="flex items-center gap-2 min-w-[170px]">
              <Layers className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span className="text-[11px] text-[var(--text-secondary)] whitespace-nowrap">Explode</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(explode * 100)}
                onChange={(e) => setExplode(Number(e.target.value) / 100)}
                aria-label="Explode Lattice Layers"
                className="w-24 accent-[var(--accent-primary)] cursor-pointer"
              />
              <span className="text-[11px] font-mono-code text-[var(--text-muted)] w-8 text-right">
                {Math.round(explode * 100)}%
              </span>
            </div>

            {/* Material Finish Selector */}
            <div className="flex items-center gap-1.5">
              {(Object.keys(FINISH_PALETTES) as AbuyaLogoFinish[]).map((fid) => {
                const p = FINISH_PALETTES[fid];
                const selected = finish === fid;
                return (
                  <button
                    key={fid}
                    type="button"
                    onClick={() => onChangeFinish(fid)}
                    className="px-2 py-1 rounded border text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors"
                    style={{
                      backgroundColor: selected ? "var(--bg-surface-3)" : "var(--bg-surface-2)",
                      borderColor: selected ? p.accentHex : "var(--border-hairline)",
                      color: selected ? "var(--text-primary)" : "var(--text-secondary)",
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: p.accentHex }}
                    />
                    <span className="hidden sm:inline">{p.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Orbit & Reset */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className="px-2.5 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer hover:bg-[var(--bg-surface-3)]"
                style={{
                  backgroundColor: "var(--bg-surface-2)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--text-primary)",
                }}
              >
                {autoRotate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{autoRotate ? "Pause" : "Orbit"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExplode(0);
                  setCameraPreset("hero");
                  setAutoRotate(true);
                  setResetNonce((n) => n + 1);
                }}
                className="p-1.5 rounded border text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer hover:bg-[var(--bg-surface-3)]"
                style={{
                  backgroundColor: "var(--bg-surface-2)",
                  borderColor: "var(--border-hairline)",
                }}
                title="Reset View"
                aria-label="Reset View"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
