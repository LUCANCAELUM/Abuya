import assert from "node:assert";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import JSZip from "jszip";
import {
  ensureInstallerArtifact,
  getAllInstallerMeta,
} from "../src/ide/installerBuilder.js";
import {
  assertSafeArchiveEntry,
  installExtensionFromUrl,
  installLocalUploadedExtensions,
  loadAllExtensions,
  normalizeThemeDefinition,
  uninstallUserPlugin,
  uninstallUserTheme,
} from "../src/ide/extensionInstaller.js";

const ROOT = process.cwd();

test("installerBuilder generates real Debian .deb package and Windows/macOS/Android archives", async () => {
  const metas = getAllInstallerMeta(ROOT);
  assert.strictEqual(metas.length, 5);

  const linuxArt = await ensureInstallerArtifact(ROOT, "linux");
  assert.ok(fs.existsSync(linuxArt.filePath));
  assert.ok(linuxArt.meta.sizeBytes && linuxArt.meta.sizeBytes > 500_000, ".deb package should contain standalone runtime");

  const debInfo = execFileSync("dpkg-deb", ["-I", linuxArt.filePath], { encoding: "utf-8" });
  assert.match(debInfo, /Package:\s+abuya-studio/);
  const debContents = execFileSync("dpkg-deb", ["-c", linuxArt.filePath], { encoding: "utf-8" });
  assert.match(debContents, /\/opt\/abuya-studio\/server\.mjs/);
  assert.match(debContents, /\/opt\/abuya-studio\/cli\.mjs/);
  assert.match(debContents, /\/usr\/local\/bin\/abuya-studio/);
  assert.match(debContents, /\/usr\/local\/bin\/abuya/);
  assert.match(debContents, /\/usr\/share\/applications\/abuya-studio\.desktop/);

  const winArt = await ensureInstallerArtifact(ROOT, "windows");
  const winZip = await JSZip.loadAsync(fs.readFileSync(winArt.filePath));
  assert.ok(winZip.file("AbuyaStudio-Setup/Install-Abuya-Studio.bat"));
  assert.ok(winZip.file("AbuyaStudio-Setup/AbuyaStudio.vbs"));
  assert.ok(winZip.file("AbuyaStudio-Setup/abuya.cmd"));
  assert.ok(winZip.file("AbuyaStudio-Setup/app/server.mjs"));
  assert.ok(winZip.file("AbuyaStudio-Setup/app/cli.mjs"));
  assert.ok(winZip.file("AbuyaStudio-Setup/app/dist/client/index.html"));

  const macArt = await ensureInstallerArtifact(ROOT, "mac");
  const macZip = await JSZip.loadAsync(fs.readFileSync(macArt.filePath));
  assert.ok(macZip.file("Install-Abuya-Studio.command"));
  assert.ok(macZip.file("Abuya Studio.app/Contents/Info.plist"));
  assert.ok(macZip.file("Abuya Studio.app/Contents/MacOS/AbuyaStudio"));
  assert.ok(macZip.file("Abuya Studio.app/Contents/Resources/app/server.mjs"));

  const androidArt = await ensureInstallerArtifact(ROOT, "android");
  const androidZip = await JSZip.loadAsync(fs.readFileSync(androidArt.filePath));
  assert.ok(androidZip.file("AbuyaStudio-Android-PWA/INSTALL.txt"));
  assert.ok(androidZip.file("AbuyaStudio-Android-PWA/www/index.html"));
});

test("extensionInstaller normalizes VS Code color themes and installs/uninstalls local theme + plugin", async () => {
  const themeId = "test-lake-victoria-theme";
  const pluginId = "test-hello-plugin";

  try {
    const vscodeTheme = {
      name: "Test Lake Victoria Theme",
      type: "dark",
      colors: {
        "editor.background": "#0a1628",
        "sideBar.background": "#0d1b30",
        "editor.foreground": "#e2e8f0",
        "button.background": "#38bdf8",
      },
      tokenColors: [
        { scope: "keyword", settings: { foreground: "#c084fc", fontStyle: "bold" } },
        { scope: "string", settings: { foreground: "#34d399" } },
      ],
    };

    const normalized = normalizeThemeDefinition(vscodeTheme, themeId);
    assert.strictEqual(normalized.id, themeId);
    assert.strictEqual(normalized.isDark, true);
    assert.strictEqual(normalized.variables["--bg-canvas"], "#0a1628");
    assert.strictEqual(normalized.variables["--accent-primary"], "#38bdf8");
    assert.ok(normalized.monacoRules.some((r) => r.token === "keyword" && r.foreground === "c084fc"));

    const themeInstall = await installLocalUploadedExtensions([
      {
        name: "test-lake-victoria-theme.json",
        base64: Buffer.from(JSON.stringify(vscodeTheme), "utf-8").toString("base64"),
      },
    ]);
    assert.strictEqual(themeInstall.installedThemes.length, 1);

    const pluginCode = [
      "// @id test-hello-plugin",
      "// @name Test Hello Plugin",
      "// @version 1.2.3",
      "export function activate(api) { api.log('hello'); }",
    ].join("\n");
    const pluginInstall = await installLocalUploadedExtensions([
      {
        name: "test-hello-plugin.js",
        base64: Buffer.from(pluginCode, "utf-8").toString("base64"),
      },
    ]);
    assert.strictEqual(pluginInstall.installedPlugins.length, 1);
    assert.strictEqual(pluginInstall.installedPlugins[0].version, "1.2.3");

    const loaded = loadAllExtensions(ROOT);
    assert.ok(loaded.themes.some((t) => t.id === themeId));
    assert.ok(loaded.plugins.some((p) => p.manifest.id === pluginId));
  } finally {
    uninstallUserTheme(themeId);
    uninstallUserPlugin(pluginId);
  }
});

test("extensionInstaller downloads zip plugin/theme from HTTP URL and rejects zip-slip traversal", async () => {
  const remoteThemeId = "test-remote-sunset";
  const remotePluginId = "test-remote-zip-plugin";

  const goodZip = new JSZip();
  goodZip.file(
    "remote-bundle/manifest.json",
    JSON.stringify({
      id: remotePluginId,
      name: "Remote Zip Plugin",
      version: "2.0.0",
      description: "Downloaded over HTTP",
      main: "index.js",
    }),
  );
  goodZip.file("remote-bundle/index.js", "export function activate(api) { api.log('remote active'); }\n");
  const goodZipBuf = await goodZip.generateAsync({ type: "nodebuffer" });

  const remoteThemeJson = JSON.stringify({
    id: remoteThemeId,
    label: "Test Remote Sunset",
    base: "vs-dark",
    variables: {
      "--bg-canvas": "#140f18",
      "--accent-primary": "#f97316",
    },
  });

  const server = http.createServer((req, res) => {
    if (req.url === "/plugin.zip") {
      res.writeHead(200, { "Content-Type": "application/zip" });
      res.end(goodZipBuf);
      return;
    }
    if (req.url === "/theme.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(remoteThemeJson);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  try {
    const zipOutcome = await installExtensionFromUrl(`http://127.0.0.1:${port}/plugin.zip`);
    assert.strictEqual(zipOutcome.installedPlugins.length, 1);
    assert.strictEqual(zipOutcome.installedPlugins[0].id, remotePluginId);

    const themeOutcome = await installExtensionFromUrl(`http://127.0.0.1:${port}/theme.json`);
    assert.strictEqual(themeOutcome.installedThemes.length, 1);
    assert.strictEqual(themeOutcome.installedThemes[0].id, remoteThemeId);

    // Verify zip-slip rejection and invalid archive rejection
    assert.throws(() => assertSafeArchiveEntry("../../outside-pwn.js"), /Unsafe archive entry path/);
    assert.throws(() => assertSafeArchiveEntry("a/../../escape.js"), /Unsafe archive entry path/);

    const emptyOtherZip = new JSZip();
    emptyOtherZip.file("readme.txt", "not an extension or theme");
    const badZipBuf = await emptyOtherZip.generateAsync({ type: "nodebuffer" });
    await assert.rejects(
      () =>
        installLocalUploadedExtensions([
          { name: "not-an-ext.zip", base64: badZipBuf.toString("base64") },
        ]),
      /Could not find a valid Abuya plugin/,
    );
  } finally {
    server.close();
    uninstallUserPlugin(remotePluginId);
    uninstallUserTheme(remoteThemeId);
  }
});
