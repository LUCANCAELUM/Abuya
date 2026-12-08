import React, { useEffect, useState } from "react";
import {
  Download,
  Monitor,
  Laptop,
  Terminal,
  Smartphone,
  Tablet,
  X,
  CheckCircle2,
  Package,
  Sparkles,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { useOS, type DevicePlatform } from "../state/usePWAInstall";

interface InstallerArtifactMeta {
  platform: "windows" | "mac" | "linux" | "android" | "ios";
  fileName: string;
  format: string;
  label: string;
  buttonLabel: string;
  description: string;
  mimeType: string;
  ready: boolean;
  sizeBytes?: number;
}

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const FALLBACK_META: Record<"windows" | "mac" | "linux" | "android" | "ios", InstallerArtifactMeta> = {
  windows: {
    platform: "windows",
    fileName: "AbuyaStudio-Windows-Installer.zip",
    format: "Windows Setup Bundle (.zip)",
    label: "Windows 10 / 11 Installer Bundle (.zip)",
    buttonLabel: "Download Windows Installer",
    description:
      "Complete standalone Windows installer bundle containing Install-Abuya-Studio.bat (Start Menu & Desktop shortcuts + abuya CLI), bundled Node runtime server, compiler/LSP core, and built Abuya Studio frontend.",
    mimeType: "application/zip",
    ready: true,
  },
  mac: {
    platform: "mac",
    fileName: "AbuyaStudio-macOS-Installer.zip",
    format: "macOS .app Installer Bundle (.zip)",
    label: "macOS Universal .app Bundle (.zip)",
    buttonLabel: "Download macOS Installer",
    description:
      "Self-contained macOS installer archive containing Abuya Studio.app, Install-Abuya-Studio.command, bundled compiler/LSP/VM core, and built Studio frontend for Apple Silicon & Intel Macs.",
    mimeType: "application/zip",
    ready: true,
  },
  linux: {
    platform: "linux",
    fileName: "abuya-studio_0.1.0_all.deb",
    format: "Debian / Ubuntu Package (.deb)",
    label: "Linux Debian / Ubuntu Package (.deb)",
    buttonLabel: "Download Linux .deb Installer",
    description:
      "Installable Debian package built with dpkg-deb. Installs Abuya Studio into /opt/abuya-studio, registers the desktop app icon & launcher, and installs abuya-studio and abuya CLI commands.",
    mimeType: "application/vnd.debian.binary-package",
    ready: true,
  },
  android: {
    platform: "android",
    fileName: "AbuyaStudio-Android-Bundle.zip",
    format: "Android Offline App Bundle (.zip)",
    label: "Android Offline App Bundle (.zip)",
    buttonLabel: "Download Android App Bundle",
    description:
      "Offline-ready PWA static distribution, app manifest, launcher icons, examples, and Android installation steps (or tap Install Now directly in Chrome for Android).",
    mimeType: "application/zip",
    ready: true,
  },
  ios: {
    platform: "ios",
    fileName: "AbuyaStudio-iOS-Bundle.zip",
    format: "iOS / iPadOS Offline App Bundle (.zip)",
    label: "iOS & iPadOS App Bundle (.zip)",
    buttonLabel: "Download iOS App Bundle",
    description:
      "Offline-ready iOS/iPadOS web distribution, app manifest, high-res icons, and Safari Add-to-Home-Screen setup guide.",
    mimeType: "application/zip",
    ready: true,
  },
};

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({ isOpen, onClose }) => {
  const { isInstallable, isInstalled, platform, install } = useOS();
  const [selectedPlatform, setSelectedPlatform] = useState<"windows" | "mac" | "linux" | "android" | "ios">(
    platform === "other" ? "linux" : platform,
  );
  const [platformTouched, setPlatformTouched] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [downloadingBundle, setDownloadingBundle] = useState(false);
  const [installers, setInstallers] = useState<Record<string, InstallerArtifactMeta>>(FALLBACK_META);
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (!platformTouched && platform !== "other") {
      setSelectedPlatform(platform);
    }
  }, [platform, platformTouched]);

  useEffect(() => {
    if (!isOpen) return;
    setDownloadError(null);
    let cancelled = false;
    void fetch("/api/ide/installer/info")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; installers?: InstallerArtifactMeta[] } | null) => {
        if (cancelled || !data?.installers) return;
        const next: Record<string, InstallerArtifactMeta> = { ...FALLBACK_META };
        for (const item of data.installers) {
          next[item.platform] = item;
        }
        setInstallers(next);
      })
      .catch(() => {
        // Fallback metadata remains usable
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    setInstalling(true);
    try {
      await install();
    } finally {
      setInstalling(false);
    }
  };

  const handleDownloadInstaller = async (targetPlatform: "windows" | "mac" | "linux" | "android" | "ios") => {
    setDownloadingBundle(true);
    setDownloadError(null);
    setDownloadSuccess(null);

    try {
      const meta = installers[targetPlatform] ?? FALLBACK_META[targetPlatform];
      const res = await fetch(`/api/ide/installer/download/${targetPlatform}`);
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errPayload?.error || `Installer build failed (${res.status})`);
      }

      const disp = res.headers.get("Content-Disposition") || "";
      const nameMatch = /filename="([^"]+)"/i.exec(disp);
      const fileName = nameMatch?.[1] || meta.fileName;

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

      setInstallers((prev) => ({
        ...prev,
        [targetPlatform]: { ...meta, sizeBytes: blob.size, ready: true },
      }));
      setDownloadSuccess(`Started download: ${fileName} (${formatBytes(blob.size)})`);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingBundle(false);
    }
  };

  const activeMeta = installers[selectedPlatform] ?? FALLBACK_META[selectedPlatform];

  const platformIcon = (p: DevicePlatform) => {
    switch (p) {
      case "windows":
        return <Monitor className="w-4 h-4 text-[var(--accent-primary)]" />;
      case "mac":
        return <Laptop className="w-4 h-4 text-[var(--accent-primary)]" />;
      case "linux":
        return <Terminal className="w-4 h-4 text-[var(--accent-primary)]" />;
      case "android":
        return <Smartphone className="w-4 h-4 text-[var(--accent-primary)]" />;
      default:
        return <Tablet className="w-4 h-4 text-[var(--accent-primary)]" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="w-full max-w-xl rounded-xl border flex flex-col shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto"
        style={{
          backgroundColor: "var(--bg-surface-1)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b shrink-0 sticky top-0 z-10"
          style={{ borderColor: "var(--border-hairline)", backgroundColor: "var(--bg-surface-2)" }}
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">Install Abuya Studio</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Real standalone application installers for Windows, macOS, Linux, Android & iOS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install modal"
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-5">
          {/* Detected Platform Banner */}
          <div
            className="flex items-center justify-between gap-3 p-3.5 rounded-lg border text-xs"
            style={{
              backgroundColor: "var(--accent-subtle)",
              borderColor: "rgba(20, 184, 166, 0.3)",
              color: "var(--accent-hover)",
            }}
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0 text-[var(--accent-primary)]" />
              <span>
                Detected Device Platform:{" "}
                <strong className="uppercase text-[var(--text-primary)]">{platform}</strong>
              </span>
            </div>
            {isInstallable && !isInstalled && (
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                disabled={installing}
                className="px-3 py-1 rounded text-xs font-semibold text-white shadow-sm transition-all cursor-pointer"
                style={{ backgroundColor: "var(--accent-primary)" }}
              >
                {installing ? "Installing…" : "Install Now (PWA)"}
              </button>
            )}
          </div>

          {/* Platform Selector Tabs */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Select Operating System / Mobile Device
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  ["windows", "Windows", Monitor],
                  ["mac", "macOS", Laptop],
                  ["linux", "Linux", Terminal],
                  ["android", "Android", Smartphone],
                  ["ios", "iPhone/iPad", Tablet],
                ] as const
              ).map(([id, name, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setPlatformTouched(true);
                    setSelectedPlatform(id);
                    setDownloadSuccess(null);
                    setDownloadError(null);
                  }}
                  className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                    selectedPlatform === id
                      ? "border-[var(--accent-primary)] bg-[var(--bg-surface-2)] text-[var(--accent-hover)] shadow-sm"
                      : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Installer Package Card */}
          <div className="space-y-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Application Installer Package
            </div>

            <div
              className="p-4 rounded-lg border space-y-3 text-xs"
              style={{ backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hairline)" }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    {platformIcon(selectedPlatform)}
                    <span className="truncate">{activeMeta.label}</span>
                  </div>
                  <div className="text-[10.5px] font-mono-code text-[var(--text-muted)] mt-1 flex items-center gap-2">
                    <span>{activeMeta.fileName}</span>
                    {activeMeta.sizeBytes ? <span>· {formatBytes(activeMeta.sizeBytes)}</span> : null}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="download-installer-btn"
                  onClick={() => void handleDownloadInstaller(selectedPlatform)}
                  disabled={downloadingBundle}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
                  style={{ backgroundColor: "var(--accent-primary)" }}
                >
                  {downloadingBundle ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Package className="w-3.5 h-3.5" />
                  )}
                  <span>{downloadingBundle ? "Preparing Package…" : activeMeta.buttonLabel}</span>
                </button>
              </div>
              <p className="text-[var(--text-secondary)] text-[11.5px] leading-relaxed m-0">
                {activeMeta.description}
              </p>
            </div>

            {downloadSuccess && (
              <div
                className="flex items-center gap-2 p-2.5 rounded-lg border text-xs"
                style={{
                  backgroundColor: "rgba(34, 197, 94, 0.1)",
                  borderColor: "rgba(34, 197, 94, 0.35)",
                  color: "var(--status-ok)",
                }}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{downloadSuccess}</span>
              </div>
            )}

            {downloadError && (
              <div
                className="flex items-center gap-2 p-2.5 rounded-lg border text-xs"
                style={{
                  backgroundColor: "rgba(239, 68, 68, 0.1)",
                  borderColor: "rgba(239, 68, 68, 0.35)",
                  color: "var(--status-error)",
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{downloadError}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between px-5 py-3 border-t bg-[var(--bg-surface-2)] text-xs shrink-0"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <span className="text-[var(--text-muted)]">Abuya Studio v0.1.0 — Standalone Dholuo IDE</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
