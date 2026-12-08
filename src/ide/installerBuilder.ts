import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";

export type InstallerPlatform = "windows" | "mac" | "linux" | "android" | "ios";

export interface InstallerPackageMeta {
  platform: InstallerPlatform;
  fileName: string;
  format: string;
  label: string;
  buttonLabel: string;
  description: string;
  mimeType: string;
  ready: boolean;
  sizeBytes?: number;
}

const VALID_PLATFORMS = new Set<InstallerPlatform>(["windows", "mac", "linux", "android", "ios"]);

export function isInstallerPlatform(val: string): val is InstallerPlatform {
  return VALID_PLATFORMS.has(val as InstallerPlatform);
}

const PLATFORM_DEFINITIONS: Record<InstallerPlatform, Omit<InstallerPackageMeta, "ready" | "sizeBytes">> = {
  windows: {
    platform: "windows",
    fileName: "AbuyaStudio-Windows-Installer.zip",
    format: "Windows Setup Bundle (.zip)",
    label: "Windows 10 / 11 Installer Bundle (.zip)",
    buttonLabel: "Download Windows Installer",
    description:
      "Complete standalone Windows installer bundle containing Install-Abuya-Studio.bat (creates Start Menu & Desktop shortcuts + abuya CLI), bundled Node runtime server, compiler/LSP core, and built Abuya Studio desktop frontend.",
    mimeType: "application/zip",
  },
  mac: {
    platform: "mac",
    fileName: "AbuyaStudio-macOS-Installer.zip",
    format: "macOS .app Installer Bundle (.zip)",
    label: "macOS Universal .app Bundle (.zip)",
    buttonLabel: "Download macOS Installer",
    description:
      "Self-contained macOS installer archive containing Abuya Studio.app, Install-Abuya-Studio.command, the bundled Abuya compiler/LSP/VM core, and built Studio frontend for Apple Silicon & Intel Macs.",
    mimeType: "application/zip",
  },
  linux: {
    platform: "linux",
    fileName: "abuya-studio_0.1.0_all.deb",
    format: "Debian / Ubuntu Package (.deb)",
    label: "Linux Debian / Ubuntu Package (.deb)",
    buttonLabel: "Download Linux .deb Installer",
    description:
      "Installable Debian package built with dpkg-deb. Installs Abuya Studio into /opt/abuya-studio, registers the desktop app icon & .desktop launcher, and installs `abuya-studio` and `abuya` CLI commands in /usr/local/bin.",
    mimeType: "application/vnd.debian.binary-package",
  },
  android: {
    platform: "android",
    fileName: "AbuyaStudio-Android-Bundle.zip",
    format: "Android Offline Web/PWA Bundle (.zip)",
    label: "Android Offline App Bundle (.zip)",
    buttonLabel: "Download Android App Bundle",
    description:
      "Offline-ready PWA static distribution, app manifest, launcher icons, examples, and Android installation steps (or tap Install Now directly in Chrome for Android).",
    mimeType: "application/zip",
  },
  ios: {
    platform: "ios",
    fileName: "AbuyaStudio-iOS-Bundle.zip",
    format: "iOS / iPadOS Offline Web/PWA Bundle (.zip)",
    label: "iOS & iPadOS App Bundle (.zip)",
    buttonLabel: "Download iOS App Bundle",
    description:
      "Offline-ready iOS/iPadOS web distribution, app manifest, high-res icons, and Safari Add-to-Home-Screen setup guide.",
    mimeType: "application/zip",
  },
};

function findExecutable(candidates: string[]): string | null {
  for (const cand of candidates) {
    if (cand.includes("/")) {
      if (fs.existsSync(cand)) return cand;
    } else {
      try {
        const found = execFileSync("which", [cand], { encoding: "utf-8" }).trim();
        if (found) return found;
      } catch {
        // continue
      }
    }
  }
  return null;
}

function getMtimeMs(filePath: string): number {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

function copyDirRecursive(srcDir: string, dstDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, ent.name);
    const dst = path.join(dstDir, ent.name);
    if (ent.isDirectory()) {
      copyDirRecursive(src, dst);
    } else if (ent.isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

function addDirectoryToZip(zip: JSZip, localDir: string, zipPrefix: string, defaultMode = 0o644): void {
  if (!fs.existsSync(localDir)) return;
  for (const ent of fs.readdirSync(localDir, { withFileTypes: true })) {
    const abs = path.join(localDir, ent.name);
    const rel = zipPrefix ? `${zipPrefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      addDirectoryToZip(zip, abs, rel, defaultMode);
    } else if (ent.isFile()) {
      const data = fs.readFileSync(abs);
      const isExec = ent.name.endsWith(".mjs") || ent.name.endsWith(".sh") || ent.name.endsWith(".command");
      zip.file(rel, data, {
        unixPermissions: isExec ? 0o755 : defaultMode,
      });
    }
  }
}

export function ensureRuntimePayload(rootDir: string): string {
  const releaseDir = path.join(rootDir, "release");
  const cacheDir = path.join(releaseDir, ".runtime-cache");
  const payloadDir = path.join(cacheDir, "payload");
  fs.mkdirSync(payloadDir, { recursive: true });

  // 1. Ensure built Vite client exists
  const clientIndex = path.join(rootDir, "dist", "client", "index.html");
  if (!fs.existsSync(clientIndex)) {
    const npxBin = findExecutable(["npx", "/usr/local/bin/npx", "/usr/bin/npx"]);
    if (npxBin) {
      execFileSync(npxBin, ["vite", "build"], { cwd: rootDir, stdio: "pipe" });
    }
  }

  // 2. Bundle standalone zero-dep server.mjs and cli.mjs via bun (if newer than cache)
  const serverMjs = path.join(payloadDir, "server.mjs");
  const cliMjs = path.join(payloadDir, "cli.mjs");
  const stampPath = path.join(cacheDir, ".build-stamp");

  const newestSourceMtime = Math.max(
    getMtimeMs(path.join(rootDir, "src", "server.ts")),
    getMtimeMs(path.join(rootDir, "src", "cli.ts")),
    getMtimeMs(path.join(rootDir, "src", "ide", "ideRoutes.ts")),
    getMtimeMs(path.join(rootDir, "src", "ide", "lspBridge.ts")),
    getMtimeMs(path.join(rootDir, "src", "ide", "extensionInstaller.ts")),
    getMtimeMs(clientIndex),
  );
  const cachedMtime = getMtimeMs(stampPath);
  const needsRebuild =
    !fs.existsSync(serverMjs) ||
    !fs.existsSync(cliMjs) ||
    !fs.existsSync(path.join(payloadDir, "dist", "client", "index.html")) ||
    newestSourceMtime > cachedMtime;

  if (!needsRebuild) {
    return payloadDir;
  }

  // Clear stale payload before refresh
  fs.rmSync(payloadDir, { recursive: true, force: true });
  fs.mkdirSync(payloadDir, { recursive: true });

  const bunBin = findExecutable(["/usr/local/bin/bun", "bun"]);
  if (bunBin) {
    execFileSync(
      bunBin,
      ["build", path.join(rootDir, "src", "server.ts"), "--target=node", "--external=vite", "--outfile", serverMjs],
      { cwd: rootDir, stdio: "pipe" },
    );
    execFileSync(
      bunBin,
      ["build", path.join(rootDir, "src", "cli.ts"), "--target=node", "--outfile", cliMjs],
      { cwd: rootDir, stdio: "pipe" },
    );
  } else {
    // Fallback to tsc dist artifacts if bun unavailable
    const distServer = path.join(rootDir, "dist", "server.js");
    const distCli = path.join(rootDir, "dist", "cli.js");
    if (fs.existsSync(distServer)) fs.copyFileSync(distServer, serverMjs);
    if (fs.existsSync(distCli)) fs.copyFileSync(distCli, cliMjs);
  }

  // Copy static assets & compiler data
  copyDirRecursive(path.join(rootDir, "dist", "client"), path.join(payloadDir, "dist", "client"));
  copyDirRecursive(path.join(rootDir, "dist-electron"), path.join(payloadDir, "dist-electron"));
  copyDirRecursive(path.join(rootDir, "terminology"), path.join(payloadDir, "terminology"));
  copyDirRecursive(path.join(rootDir, "examples"), path.join(payloadDir, "examples"));
  copyDirRecursive(path.join(rootDir, "ide", "themes"), path.join(payloadDir, "ide", "themes"));

  const docSrc = path.join(rootDir, "docs", "ABUYA_PHASE1_SPEC.md");
  if (fs.existsSync(docSrc)) {
    fs.mkdirSync(path.join(payloadDir, "docs"), { recursive: true });
    fs.copyFileSync(docSrc, path.join(payloadDir, "docs", "ABUYA_PHASE1_SPEC.md"));
  }

  for (const singleFile of ["Abuya.toml", "electron-builder.json", "LICENSE", "README.md"]) {
    const src = path.join(rootDir, singleFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(payloadDir, singleFile));
    }
  }

  // Standalone package.json (no dev dependencies required)
  const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf-8")) as {
    name?: string;
    version?: string;
  };
  fs.writeFileSync(
    path.join(payloadDir, "package.json"),
    JSON.stringify(
      {
        name: rootPkg.name ?? "abuya",
        version: rootPkg.version ?? "0.1.0",
        type: "module",
        main: "server.mjs",
        bin: { abuya: "cli.mjs" },
        scripts: {
          start: "NODE_ENV=production node server.mjs",
          abuya: "node cli.mjs",
        },
      },
      null,
      2,
    ),
    "utf-8",
  );

  // Copy icons
  const iconPng = path.join(rootDir, "ide", "public", "pwa-512x512.png");
  const iconSvg = path.join(rootDir, "ide", "public", "icon.svg");
  fs.mkdirSync(path.join(payloadDir, "assets"), { recursive: true });
  if (fs.existsSync(iconPng)) fs.copyFileSync(iconPng, path.join(payloadDir, "assets", "abuya-studio.png"));
  if (fs.existsSync(iconSvg)) fs.copyFileSync(iconSvg, path.join(payloadDir, "assets", "abuya-studio.svg"));

  fs.writeFileSync(stampPath, String(Date.now()), "utf-8");
  return payloadDir;
}

async function buildLinuxDeb(rootDir: string, payloadDir: string, outPath: string): Promise<void> {
  const dpkgDeb = findExecutable(["/usr/bin/dpkg-deb", "dpkg-deb"]);
  if (!dpkgDeb) {
    throw new Error("dpkg-deb not installed on build host");
  }

  const staging = path.join(rootDir, "release", ".deb-staging");
  fs.rmSync(staging, { recursive: true, force: true });

  const debianDir = path.join(staging, "DEBIAN");
  const optAppDir = path.join(staging, "opt", "abuya-studio");
  const binDir = path.join(staging, "usr", "local", "bin");
  const appsDir = path.join(staging, "usr", "share", "applications");
  const pngIconDir = path.join(staging, "usr", "share", "icons", "hicolor", "512x512", "apps");
  const svgIconDir = path.join(staging, "usr", "share", "icons", "hicolor", "scalable", "apps");

  fs.mkdirSync(debianDir, { recursive: true });
  fs.mkdirSync(optAppDir, { recursive: true });
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(appsDir, { recursive: true });
  fs.mkdirSync(pngIconDir, { recursive: true });
  fs.mkdirSync(svgIconDir, { recursive: true });

  copyDirRecursive(payloadDir, optAppDir);

  fs.writeFileSync(
    path.join(debianDir, "control"),
    [
      "Package: abuya-studio",
      "Version: 0.1.0",
      "Section: devel",
      "Priority: optional",
      "Architecture: all",
      "Maintainer: Abuya Language Team <dev@abuya.dev>",
      "Depends: nodejs (>= 18)",
      "Description: Abuya Studio Desktop IDE & Compiler",
      " Native Dholuo-based programming language IDE, Register VM,",
      " SSA/WASM/LLVM compiler toolchain, and Language Server.",
      "",
    ].join("\n"),
    "utf-8",
  );

  const postinstPath = path.join(debianDir, "postinst");
  fs.writeFileSync(
    postinstPath,
    [
      "#!/usr/bin/env bash",
      "set -e",
      "chmod +x /usr/local/bin/abuya-studio /usr/local/bin/abuya /opt/abuya-studio/cli.mjs /opt/abuya-studio/server.mjs || true",
      "if command -v update-desktop-database >/dev/null 2>&1; then",
      "  update-desktop-database /usr/share/applications >/dev/null 2>&1 || true",
      "fi",
      "",
    ].join("\n"),
    "utf-8",
  );
  fs.chmodSync(postinstPath, 0o755);

  const studioLauncher = path.join(binDir, "abuya-studio");
  fs.writeFileSync(
    studioLauncher,
    [
      "#!/usr/bin/env bash",
      "set -e",
      'PORT="${ABUYA_IDE_PORT:-3000}"',
      'APP_SYSTEM="/opt/abuya-studio"',
      'WORKSPACE="${1:-$HOME/.local/share/abuya-studio}"',
      'mkdir -p "$WORKSPACE"',
      "# Link read-only runtime components and ensure user-writable starter workspace",
      'for item in server.mjs cli.mjs dist dist-electron terminology docs package.json electron-builder.json assets; do',
      '  if [ -e "$APP_SYSTEM/$item" ]; then',
      '    ln -sfn "$APP_SYSTEM/$item" "$WORKSPACE/$item"',
      "  fi",
      "done",
      'if [ ! -d "$WORKSPACE/examples" ] && [ -d "$APP_SYSTEM/examples" ]; then',
      '  cp -r "$APP_SYSTEM/examples" "$WORKSPACE/examples"',
      "fi",
      'if [ ! -f "$WORKSPACE/Abuya.toml" ] && [ -f "$APP_SYSTEM/Abuya.toml" ]; then',
      '  cp "$APP_SYSTEM/Abuya.toml" "$WORKSPACE/Abuya.toml"',
      "fi",
      'cd "$WORKSPACE"',
      'URL="http://127.0.0.1:${PORT}/"',
      'if ! curl -fsS "$URL" >/dev/null 2>&1; then',
      '  nohup env NODE_ENV=production PORT="$PORT" node "$WORKSPACE/server.mjs" >/tmp/abuya-studio.log 2>&1 &',
      "  for _ in $(seq 1 40); do",
      '    if curl -fsS "$URL" >/dev/null 2>&1; then break; fi',
      "    sleep 0.15",
      "  done",
      "fi",
      'if command -v google-chrome >/dev/null 2>&1; then',
      '  exec google-chrome --app="$URL" >/dev/null 2>&1 &',
      'elif command -v chromium >/dev/null 2>&1; then',
      '  exec chromium --app="$URL" >/dev/null 2>&1 &',
      'elif command -v chromium-browser >/dev/null 2>&1; then',
      '  exec chromium-browser --app="$URL" >/dev/null 2>&1 &',
      'elif command -v brave-browser >/dev/null 2>&1; then',
      '  exec brave-browser --app="$URL" >/dev/null 2>&1 &',
      'elif command -v xdg-open >/dev/null 2>&1; then',
      '  exec xdg-open "$URL" >/dev/null 2>&1 &',
      "else",
      '  echo "Abuya Studio running at $URL"',
      "fi",
      "",
    ].join("\n"),
    "utf-8",
  );
  fs.chmodSync(studioLauncher, 0o755);

  const cliLauncher = path.join(binDir, "abuya");
  fs.writeFileSync(
    cliLauncher,
    ["#!/usr/bin/env bash", 'exec node /opt/abuya-studio/cli.mjs "$@"', ""].join("\n"),
    "utf-8",
  );
  fs.chmodSync(cliLauncher, 0o755);

  fs.writeFileSync(
    path.join(appsDir, "abuya-studio.desktop"),
    [
      "[Desktop Entry]",
      "Type=Application",
      "Name=Abuya Studio",
      "GenericName=Abuya IDE",
      "Comment=Dholuo-based Programming Language IDE & Compiler",
      "Exec=/usr/local/bin/abuya-studio",
      "Icon=abuya-studio",
      "Categories=Development;IDE;",
      "Terminal=false",
      "StartupNotify=true",
      "",
    ].join("\n"),
    "utf-8",
  );

  const pngSrc = path.join(payloadDir, "assets", "abuya-studio.png");
  const svgSrc = path.join(payloadDir, "assets", "abuya-studio.svg");
  if (fs.existsSync(pngSrc)) fs.copyFileSync(pngSrc, path.join(pngIconDir, "abuya-studio.png"));
  if (fs.existsSync(svgSrc)) fs.copyFileSync(svgSrc, path.join(svgIconDir, "abuya-studio.svg"));

  execFileSync(dpkgDeb, ["--build", "--root-owner-group", staging, outPath], { stdio: "pipe" });
  fs.rmSync(staging, { recursive: true, force: true });
}

async function buildWindowsZip(payloadDir: string, outPath: string): Promise<void> {
  const zip = new JSZip();
  const root = "AbuyaStudio-Setup";

  zip.file(
    `${root}/Install-Abuya-Studio.bat`,
    [
      "@echo off",
      "setlocal enabledelayedexpansion",
      "title Installing Abuya Studio...",
      "echo ================================================================",
      "echo   ABUYA STUDIO INSTALLER (Windows 10/11)",
      "echo ================================================================",
      "where node >nul 2>nul",
      "if errorlevel 1 (",
      "  echo [ERROR] Node.js 18+ is required to run Abuya Studio.",
      "  echo Opening https://nodejs.org/ in your browser...",
      '  start "" "https://nodejs.org/"',
      "  pause",
      "  exit /b 1",
      ")",
      'set "INSTALL_DIR=%LOCALAPPDATA%\\AbuyaStudio"',
      'echo Installing Abuya Studio to "%INSTALL_DIR%"...',
      'if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"',
      'xcopy /E /I /Y "%~dp0app\\*" "%INSTALL_DIR%\\" >nul',
      'if not exist "%INSTALL_DIR%\\bin" mkdir "%INSTALL_DIR%\\bin"',
      'copy /Y "%~dp0abuya.cmd" "%INSTALL_DIR%\\bin\\abuya.cmd" >nul',
      'copy /Y "%~dp0Launch-Abuya-Studio.bat" "%INSTALL_DIR%\\Launch-Abuya-Studio.bat" >nul',
      'copy /Y "%~dp0AbuyaStudio.vbs" "%INSTALL_DIR%\\AbuyaStudio.vbs" >nul',
      "",
      'set "STARTMENU=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Abuya Studio.lnk"',
      'set "DESKTOP=%USERPROFILE%\\Desktop\\Abuya Studio.lnk"',
      'powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s1 = $ws.CreateShortcut(\'%STARTMENU%\'); $s1.TargetPath = \'wscript.exe\'; $s1.Arguments = \'\"%INSTALL_DIR%\\AbuyaStudio.vbs\"\'; $s1.WorkingDirectory = \'%INSTALL_DIR%\'; $s1.Save(); $s2 = $ws.CreateShortcut(\'%DESKTOP%\'); $s2.TargetPath = \'wscript.exe\'; $s2.Arguments = \'\"%INSTALL_DIR%\\AbuyaStudio.vbs\"\'; $s2.WorkingDirectory = \'%INSTALL_DIR%\'; $s2.Save()"',
      "",
      'echo Installation complete! Shortcuts added to Start Menu & Desktop.',
      'echo CLI installed at "%INSTALL_DIR%\\bin\\abuya.cmd".',
      'echo Launching Abuya Studio...',
      'start "" wscript.exe "%INSTALL_DIR%\\AbuyaStudio.vbs"',
      "endlocal",
      "",
    ].join("\r\n"),
  );

  zip.file(
    `${root}/Launch-Abuya-Studio.bat`,
    [
      "@echo off",
      'cd /d "%~dp0"',
      "set NODE_ENV=production",
      "if not defined PORT set PORT=3000",
      'start /B "" node "%~dp0server.mjs"',
      "timeout /t 2 /nobreak >nul",
      "if exist \"%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe\" (",
      '  start "" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" --app=http://127.0.0.1:%PORT%/',
      "  exit /b 0",
      ")",
      'if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (',
      '  start "" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" --app=http://127.0.0.1:%PORT%/',
      "  exit /b 0",
      ")",
      'start "" "http://127.0.0.1:%PORT%/"',
      "",
    ].join("\r\n"),
  );

  zip.file(
    `${root}/AbuyaStudio.vbs`,
    [
      'Set WshShell = CreateObject("WScript.Shell")',
      'fsoDir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)',
      'WshShell.Run "cmd /c """ & fsoDir & "\\Launch-Abuya-Studio.bat""", 0, False',
      "",
    ].join("\r\n"),
  );

  zip.file(`${root}/abuya.cmd`, ['@echo off', 'node "%~dp0..\\cli.mjs" %*', ""].join("\r\n"));

  zip.file(
    `${root}/README-WINDOWS.txt`,
    [
      "ABUYA STUDIO — WINDOWS INSTALLER",
      "1. Extract this zip archive.",
      "2. Double-click Install-Abuya-Studio.bat.",
      "3. Abuya Studio installs to %LOCALAPPDATA%\\AbuyaStudio, adds Start Menu & Desktop shortcuts, and launches immediately.",
      "Requirement: Node.js 18 or newer.",
      "",
    ].join("\r\n"),
  );

  addDirectoryToZip(zip, payloadDir, `${root}/app`);

  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  fs.writeFileSync(outPath, buf);
}

async function buildMacZip(payloadDir: string, outPath: string): Promise<void> {
  const zip = new JSZip();
  const bundle = "Abuya Studio.app";

  zip.file(
    "Install-Abuya-Studio.command",
    [
      "#!/usr/bin/env bash",
      "set -e",
      'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
      'SRC_APP="$SCRIPT_DIR/Abuya Studio.app"',
      'DEST_DIR="/Applications"',
      'if [ ! -w "$DEST_DIR" ]; then DEST_DIR="$HOME/Applications"; mkdir -p "$DEST_DIR"; fi',
      'echo "Installing Abuya Studio to $DEST_DIR..."',
      'rm -rf "$DEST_DIR/Abuya Studio.app"',
      'cp -R "$SRC_APP" "$DEST_DIR/Abuya Studio.app"',
      'xattr -dr com.apple.quarantine "$DEST_DIR/Abuya Studio.app" >/dev/null 2>&1 || true',
      'mkdir -p "$HOME/.local/bin"',
      'cat << \'EOF\' > "$HOME/.local/bin/abuya"',
      "#!/usr/bin/env bash",
      'exec node "$HOME/Applications/Abuya Studio.app/Contents/Resources/app/cli.mjs" "$@"',
      "EOF",
      'chmod +x "$HOME/.local/bin/abuya"',
      'echo "Abuya Studio installed! Launching..."',
      'open "$DEST_DIR/Abuya Studio.app"',
      "",
    ].join("\n"),
    { unixPermissions: 0o755 },
  );

  zip.file(
    `${bundle}/Contents/Info.plist`,
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      "  <key>CFBundleDevelopmentRegion</key><string>en</string>",
      "  <key>CFBundleExecutable</key><string>AbuyaStudio</string>",
      "  <key>CFBundleIdentifier</key><string>dev.abuya.studio</string>",
      "  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>",
      "  <key>CFBundleName</key><string>Abuya Studio</string>",
      "  <key>CFBundleDisplayName</key><string>Abuya Studio</string>",
      "  <key>CFBundlePackageType</key><string>APPL</string>",
      "  <key>CFBundleShortVersionString</key><string>0.1.0</string>",
      "  <key>CFBundleVersion</key><string>0.1.0</string>",
      "  <key>LSMinimumSystemVersion</key><string>12.0</string>",
      "  <key>NSHighResolutionCapable</key><true/>",
      "</dict>",
      "</plist>",
      "",
    ].join("\n"),
    { unixPermissions: 0o644 },
  );

  zip.file(
    `${bundle}/Contents/MacOS/AbuyaStudio`,
    [
      "#!/usr/bin/env bash",
      "set -e",
      'export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"',
      'CONTENTS_DIR="$(cd "$(dirname "$0")/.." && pwd)"',
      'RESOURCES_APP="$CONTENTS_DIR/Resources/app"',
      'WORKSPACE="$HOME/Library/Application Support/AbuyaStudio"',
      'mkdir -p "$WORKSPACE"',
      'for item in server.mjs cli.mjs dist dist-electron terminology docs package.json electron-builder.json assets; do',
      '  if [ -e "$RESOURCES_APP/$item" ]; then',
      '    ln -sfn "$RESOURCES_APP/$item" "$WORKSPACE/$item"',
      "  fi",
      "done",
      'if [ ! -d "$WORKSPACE/examples" ] && [ -d "$RESOURCES_APP/examples" ]; then',
      '  cp -R "$RESOURCES_APP/examples" "$WORKSPACE/examples"',
      "fi",
      'if [ ! -f "$WORKSPACE/Abuya.toml" ] && [ -f "$RESOURCES_APP/Abuya.toml" ]; then',
      '  cp "$RESOURCES_APP/Abuya.toml" "$WORKSPACE/Abuya.toml"',
      "fi",
      'if ! command -v node >/dev/null 2>&1; then',
      '  osascript -e \'display dialog "Node.js 18+ is required to run Abuya Studio. Download from nodejs.org." buttons {"OK"} default button 1\'',
      "  open https://nodejs.org/",
      "  exit 1",
      "fi",
      'PORT="${ABUYA_IDE_PORT:-3000}"',
      'cd "$WORKSPACE"',
      'URL="http://127.0.0.1:${PORT}/"',
      'if ! curl -fsS "$URL" >/dev/null 2>&1; then',
      '  nohup env NODE_ENV=production PORT="$PORT" node "$WORKSPACE/server.mjs" >/tmp/abuya-studio.log 2>&1 &',
      "  for _ in $(seq 1 40); do",
      '    if curl -fsS "$URL" >/dev/null 2>&1; then break; fi',
      "    sleep 0.15",
      "  done",
      "fi",
      'if [ -d "/Applications/Google Chrome.app" ]; then',
      '  open -na "Google Chrome" --args --app="$URL"',
      "else",
      '  open "$URL"',
      "fi",
      "",
    ].join("\n"),
    { unixPermissions: 0o755 },
  );

  addDirectoryToZip(zip, payloadDir, `${bundle}/Contents/Resources/app`);

  const buf = await zip.generateAsync({
    type: "nodebuffer",
    platform: "UNIX",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  fs.writeFileSync(outPath, buf);
}

async function buildMobileZip(platform: "android" | "ios", payloadDir: string, outPath: string): Promise<void> {
  const zip = new JSZip();
  const root = platform === "android" ? "AbuyaStudio-Android-PWA" : "AbuyaStudio-iOS-PWA";

  addDirectoryToZip(zip, path.join(payloadDir, "dist", "client"), `${root}/www`);
  addDirectoryToZip(zip, path.join(payloadDir, "examples"), `${root}/examples`);
  const specSrc = path.join(payloadDir, "docs", "ABUYA_PHASE1_SPEC.md");
  if (fs.existsSync(specSrc)) {
    zip.file(`${root}/ABUYA_PHASE1_SPEC.md`, fs.readFileSync(specSrc));
  }

  zip.file(
    `${root}/INSTALL.txt`,
    platform === "android"
      ? [
          "ABUYA STUDIO — ANDROID OFFLINE APP BUNDLE",
          "",
          "Option A (Fastest 1-Click Mobile Install):",
          "  1. Open your Abuya Studio URL in Google Chrome for Android.",
          "  2. Tap the Chrome menu (3 dots) -> 'Install app' / 'Add to Home screen'.",
          "",
          "Option B (Self-Host Offline Static Bundle):",
          "  Serve the included ./www folder over HTTPS or localhost and install as PWA.",
          "",
        ].join("\n")
      : [
          "ABUYA STUDIO — iOS & iPadOS OFFLINE APP BUNDLE",
          "",
          "Option A (Fastest Safari App Install):",
          "  1. Open your Abuya Studio URL in Apple Safari on iPhone or iPad.",
          "  2. Tap the Share icon -> 'Add to Home Screen'.",
          "",
          "Option B (Self-Host Offline Static Bundle):",
          "  Serve the included ./www folder over HTTPS and add to Home Screen in Safari.",
          "",
        ].join("\n"),
  );

  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  fs.writeFileSync(outPath, buf);
}

export async function ensureInstallerArtifact(
  rootDir: string,
  platform: InstallerPlatform,
): Promise<{ meta: InstallerPackageMeta; filePath: string }> {
  const def = PLATFORM_DEFINITIONS[platform];
  const releaseDir = path.join(rootDir, "release");
  fs.mkdirSync(releaseDir, { recursive: true });
  const outPath = path.join(releaseDir, def.fileName);

  const payloadDir = ensureRuntimePayload(rootDir);
  const stampMtime = getMtimeMs(path.join(releaseDir, ".runtime-cache", ".build-stamp"));
  const existingMtime = getMtimeMs(outPath);

  if (!fs.existsSync(outPath) || existingMtime < stampMtime) {
    if (platform === "linux") {
      await buildLinuxDeb(rootDir, payloadDir, outPath);
    } else if (platform === "windows") {
      await buildWindowsZip(payloadDir, outPath);
    } else if (platform === "mac") {
      await buildMacZip(payloadDir, outPath);
    } else {
      await buildMobileZip(platform, payloadDir, outPath);
    }
  }

  const stat = fs.statSync(outPath);
  return {
    filePath: outPath,
    meta: {
      ...def,
      ready: true,
      sizeBytes: stat.size,
    },
  };
}

export function getAllInstallerMeta(rootDir: string): InstallerPackageMeta[] {
  const releaseDir = path.join(rootDir, "release");
  const dpkgAvailable = Boolean(findExecutable(["/usr/bin/dpkg-deb", "dpkg-deb"]));

  return (Object.keys(PLATFORM_DEFINITIONS) as InstallerPlatform[]).map((p) => {
    const def = PLATFORM_DEFINITIONS[p];
    const filePath = path.join(releaseDir, def.fileName);
    const exists = fs.existsSync(filePath);
    const sizeBytes = exists ? fs.statSync(filePath).size : undefined;
    const ready = p === "linux" ? dpkgAvailable : true;
    return {
      ...def,
      ready,
      sizeBytes,
    };
  });
}
