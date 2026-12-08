import React, { useState } from "react";
import { Download, Monitor, Laptop, Terminal, Smartphone, Tablet, X, CheckCircle2, Package, Sparkles } from "lucide-react";
import { useOS, type DevicePlatform } from "../state/usePWAInstall";

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({ isOpen, onClose }) => {
  const { isInstallable, isInstalled, platform, install } = useOS();
  const [selectedPlatform, setSelectedPlatform] = useState<DevicePlatform>(
    platform === "other" ? "windows" : platform
  );
  const [installing, setInstalling] = useState(false);
  const [downloadingBundle, setDownloadingBundle] = useState(false);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    setInstalling(true);
    try {
      await install();
    } finally {
      setInstalling(false);
    }
  };

  const handleDownloadInstaller = (targetPlatform: DevicePlatform) => {
    setDownloadingBundle(true);
    setTimeout(() => {
      let fileName = "AbuyaStudio-installer-instructions.txt";
      let bundleContent = "";

      if (targetPlatform === "windows") {
        fileName = "AbuyaStudio-Windows-Setup.exe.txt";
        bundleContent = [
          `================================================================`,
          ` ABUYA STUDIO NATIVE INSTALLER BUNDLE (WINDOWS x64)`,
          `================================================================`,
          `Runtime: Abuya Compiler & Register VM v1.0.0 (Pure Dholuo)`,
          `Target: Windows 10 / 11 (Surface, Dell, HP, Lenovo, ASUS)`,
          ``,
          `INSTALLATION OPTIONS:`,
          `1. 1-Click PWA Install: Open Abuya Studio in Edge or Chrome and click 'Install App'.`,
          `2. Standalone Native Build: Run 'npm run package:win' in the terminal to produce`,
          `   the executable NSIS installer: release/Abuya Studio Setup.exe`,
          ``,
          `Happy Coding in Abuya!`,
        ].join("\n");
      } else if (targetPlatform === "mac") {
        fileName = "AbuyaStudio-macOS-Universal.dmg.txt";
        bundleContent = [
          `================================================================`,
          ` ABUYA STUDIO NATIVE INSTALLER BUNDLE (macOS APPLE SILICON & INTEL)`,
          `================================================================`,
          `Runtime: Abuya Compiler & Register VM v1.0.0 (Pure Dholuo)`,
          `Target: macOS 12+ (MacBook Air, MacBook Pro, Mac mini, iMac)`,
          ``,
          `INSTALLATION OPTIONS:`,
          `1. 1-Click PWA Install: In Chrome or Safari, click 'File -> Add to Dock' or 'Install'.`,
          `2. Standalone Native Build: Run 'npm run package:mac' in the terminal to produce`,
          `   the universal disk image: release/Abuya Studio.dmg`,
          ``,
          `Happy Coding in Abuya!`,
        ].join("\n");
      } else if (targetPlatform === "linux") {
        fileName = "AbuyaStudio-Linux-x86_64.AppImage.txt";
        bundleContent = [
          `================================================================`,
          ` ABUYA STUDIO NATIVE INSTALLER BUNDLE (LINUX x64)`,
          `================================================================`,
          `Runtime: Abuya Compiler & Register VM v1.0.0 (Pure Dholuo)`,
          `Target: Ubuntu, Fedora, Debian, Arch Linux, Pop!_OS`,
          ``,
          `INSTALLATION OPTIONS:`,
          `1. 1-Click PWA Install: In Chrome/Brave, select 'Install Abuya Studio'.`,
          `2. Standalone Native Build: Run 'npm run package:linux' in the terminal to produce`,
          `   the standalone executable AppImage: release/Abuya-Studio.AppImage`,
          ``,
          `Happy Coding in Abuya!`,
        ].join("\n");
      } else if (targetPlatform === "android") {
        fileName = "AbuyaStudio-Android-PWA.txt";
        bundleContent = [
          `================================================================`,
          ` ABUYA STUDIO MOBILE INSTALLER BUNDLE (ANDROID)`,
          `================================================================`,
          `Runtime: Abuya Web & Mobile PWA Engine (Pure Dholuo)`,
          `Target: Android Phones & Tablets (Samsung, Google Pixel, OnePlus)`,
          ``,
          `INSTALLATION INSTRUCTIONS:`,
          `1. Open Abuya Studio in Google Chrome for Android.`,
          `2. Tap the browser menu (3 dots in top right).`,
          `3. Tap 'Install app' or 'Add to Home screen'.`,
          `4. Abuya Studio will install as a native mobile app with offline compiler support.`,
          ``,
          `Happy Coding in Abuya on Mobile!`,
        ].join("\n");
      } else {
        fileName = "AbuyaStudio-iOS-PWA.txt";
        bundleContent = [
          `================================================================`,
          ` ABUYA STUDIO MOBILE INSTALLER BUNDLE (iOS / iPADOS)`,
          `================================================================`,
          `Runtime: Abuya Web & Mobile PWA Engine (Pure Dholuo)`,
          `Target: iPhone & iPad`,
          ``,
          `INSTALLATION INSTRUCTIONS:`,
          `1. Open Abuya Studio in Apple Safari.`,
          `2. Tap the 'Share' icon in the bottom toolbar.`,
          `3. Scroll down and tap 'Add to Home Screen'.`,
          `4. Abuya Studio will launch in full screen app mode from your home screen.`,
          ``,
          `Happy Coding in Abuya on iOS!`,
        ].join("\n");
      }

      const blob = new Blob([bundleContent], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setDownloadingBundle(false);
    }, 500);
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
              <p className="text-xs text-[var(--text-secondary)]">Native app versions for Windows, Mac, Linux, Android & iOS</p>
            </div>
          </div>
          <button
            onClick={onClose}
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
              <span>Detected Device Platform: <strong className="uppercase text-[var(--text-primary)]">{platform}</strong></span>
            </div>
            {isInstallable && !isInstalled && (
              <button
                onClick={handleInstallClick}
                disabled={installing}
                className="px-3 py-1 rounded text-xs font-semibold text-white shadow-sm transition-all cursor-pointer"
                style={{ backgroundColor: "var(--accent-primary)" }}
              >
                {installing ? "Installing…" : "Install Now"}
              </button>
            )}
          </div>

          {/* Platform Selector Tabs */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Select Operating System / Mobile Device
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedPlatform("windows")}
                className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                  selectedPlatform === "windows"
                    ? "border-[var(--accent-primary)] bg-[var(--bg-surface-2)] text-[var(--accent-hover)] shadow-sm"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Monitor className="w-4 h-4" />
                <span>Windows</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlatform("mac")}
                className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                  selectedPlatform === "mac"
                    ? "border-[var(--accent-primary)] bg-[var(--bg-surface-2)] text-[var(--accent-hover)] shadow-sm"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Laptop className="w-4 h-4" />
                <span>macOS</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlatform("linux")}
                className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                  selectedPlatform === "linux"
                    ? "border-[var(--accent-primary)] bg-[var(--bg-surface-2)] text-[var(--accent-hover)] shadow-sm"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Terminal className="w-4 h-4" />
                <span>Linux</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlatform("android")}
                className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                  selectedPlatform === "android"
                    ? "border-[var(--accent-primary)] bg-[var(--bg-surface-2)] text-[var(--accent-hover)] shadow-sm"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Smartphone className="w-4 h-4" />
                <span>Android</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlatform("ios")}
                className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                  selectedPlatform === "ios"
                    ? "border-[var(--accent-primary)] bg-[var(--bg-surface-2)] text-[var(--accent-hover)] shadow-sm"
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Tablet className="w-4 h-4" />
                <span>iPhone/iPad</span>
              </button>
            </div>
          </div>

          {/* Conditional Distinct Download Cards per Platform */}
          <div className="space-y-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Native Binary & Installer Packages
            </div>

            {selectedPlatform === "windows" && (
              <div
                className="p-4 rounded-lg border space-y-3 text-xs"
                style={{ backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>Windows 10 / 11 Desktop Application (.exe)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadInstaller("windows")}
                    disabled={downloadingBundle}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>{downloadingBundle ? "Downloading…" : "Download Windows Installer"}</span>
                  </button>
                </div>
                <p className="text-[var(--text-secondary)] text-[11.5px] leading-relaxed">
                  Native Windows installer package (NSIS setup executable) or standalone desktop executable. Fully integrates with the Windows Start Menu, Taskbar pinning, and offline Register VM compilation.
                </p>
              </div>
            )}

            {selectedPlatform === "mac" && (
              <div
                className="p-4 rounded-lg border space-y-3 text-xs"
                style={{ backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Laptop className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>macOS Universal Disk Image (.dmg)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadInstaller("mac")}
                    disabled={downloadingBundle}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>{downloadingBundle ? "Downloading…" : "Download macOS DMG"}</span>
                  </button>
                </div>
                <p className="text-[var(--text-secondary)] text-[11.5px] leading-relaxed">
                  Universal macOS disk image for Apple Silicon (M1, M2, M3, M4) and Intel MacBooks. Drag-and-drop installation into Applications with native Dock persistence and metal-accelerated rendering.
                </p>
              </div>
            )}

            {selectedPlatform === "linux" && (
              <div
                className="p-4 rounded-lg border space-y-3 text-xs"
                style={{ backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>Linux x86_64 AppImage & .deb Package</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadInstaller("linux")}
                    disabled={downloadingBundle}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>{downloadingBundle ? "Downloading…" : "Download Linux AppImage"}</span>
                  </button>
                </div>
                <p className="text-[var(--text-secondary)] text-[11.5px] leading-relaxed">
                  Standalone executable AppImage and Debian package for Ubuntu, Fedora, Debian, and Arch Linux laptops. Features seamless GNOME/KDE desktop app launcher integration and PTY terminal support.
                </p>
              </div>
            )}

            {selectedPlatform === "android" && (
              <div
                className="p-4 rounded-lg border space-y-3 text-xs"
                style={{ backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>Android Mobile App (PWA & APK Build)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadInstaller("android")}
                    disabled={downloadingBundle}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>{downloadingBundle ? "Downloading…" : "Get Android Guide"}</span>
                  </button>
                </div>
                <p className="text-[var(--text-secondary)] text-[11.5px] leading-relaxed">
                  Optimized mobile PWA configuration for Android phones and tablets. Open Abuya Studio in Google Chrome for Android and select <strong>"Install App"</strong> from the menu to run as a native mobile application.
                </p>
              </div>
            )}

            {selectedPlatform === "ios" && (
              <div
                className="p-4 rounded-lg border space-y-3 text-xs"
                style={{ backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hairline)" }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Tablet className="w-4 h-4 text-[var(--accent-primary)]" />
                    <span>iOS & iPadOS App (Apple Safari PWA)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadInstaller("ios")}
                    disabled={downloadingBundle}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>{downloadingBundle ? "Downloading…" : "Get iOS Guide"}</span>
                  </button>
                </div>
                <p className="text-[var(--text-secondary)] text-[11.5px] leading-relaxed">
                  Optimized mobile PWA configuration for iPhone and iPad. Open Abuya Studio in Apple Safari, tap the Share toolbar icon, and select <strong>"Add to Home Screen"</strong> for full-screen touch coding.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between px-5 py-3 border-t bg-[var(--bg-surface-2)] text-xs shrink-0"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <span className="text-[var(--text-muted)]">Abuya Studio v1.0.0 — Pure Dholuo Language IDE</span>
          <button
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
