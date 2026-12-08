import type { ParsedDiagnostic } from "../language/errorParser";
import { registerCustomThemeDefinitions, type CustomThemeDefinition } from "../language/abuyaTheme";

export interface PluginCommandContribution {
  id: string;
  title: string;
  category: string;
  pluginId: string;
  run: (ctx: { activeFilePath: string | null; activeContent: string }) => void;
}

export interface PluginThemeContribution {
  id: string;
  label: string;
  monacoTheme: string;
  pluginId: string;
}

export interface PluginPanelData {
  summary?: string;
  items?: Array<{ label: string; value: string }>;
}

export interface PluginPanelContribution {
  id: string;
  title: string;
  description: string;
  pluginId: string;
  data?: PluginPanelData;
}

export interface LoadedPluginRecord {
  id: string;
  name: string;
  version: string;
  description: string;
  sourcePath: string;
  active: boolean;
  removable?: boolean;
  error?: string;
}

type BeforeCompileHook = (payload: {
  filePath: string;
  code: string;
}) => { diagnostics?: Array<Omit<ParsedDiagnostic, "id" | "file" | "source">> } | void;

type DidSaveHook = (payload: { filePath: string; code: string }) => void;

export interface PluginHostSnapshot {
  pluginDir: string;
  themeDir: string;
  plugins: LoadedPluginRecord[];
  customThemes: CustomThemeDefinition[];
  commands: PluginCommandContribution[];
  themes: PluginThemeContribution[];
  panels: PluginPanelContribution[];
  logs: string[];
}

export interface ExtensionInstallOutcome {
  ok: boolean;
  message: string;
  installedPlugins: Array<{ id: string; name: string; version: string }>;
  installedThemes: Array<{ id: string; label: string }>;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

interface ServerExtensionsPayload {
  pluginDir?: string;
  themeDir?: string;
  plugins: Array<{
    manifest: {
      id?: string;
      name?: string;
      version?: string;
      description?: string;
    };
    code: string;
    sourcePath: string;
    removable?: boolean;
  }>;
  themes?: CustomThemeDefinition[];
}

export class SandboxedPluginManager {
  private pluginDir = "~/.abuya-ide/plugins";
  private themeDir = "~/.abuya-ide/themes";
  private plugins: LoadedPluginRecord[] = [];
  private customThemes: CustomThemeDefinition[] = [];
  private commands: PluginCommandContribution[] = [];
  private themes: PluginThemeContribution[] = [];
  private panels: PluginPanelContribution[] = [];
  private beforeCompileHooks: BeforeCompileHook[] = [];
  private didSaveHooks: DidSaveHook[] = [];
  private logs: string[] = [];
  private listeners = new Set<() => void>();
  private openPanelCallback?: (panelId: string) => void;
  private notifyCallback?: (message: string) => void;
  private loadSeq = 0;
  private inflightLoad: Promise<void> | null = null;

  setCallbacks(opts: { openPanel: (panelId: string) => void; notify: (msg: string) => void }) {
    this.openPanelCallback = opts.openPanel;
    this.notifyCallback = opts.notify;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  getSnapshot(): PluginHostSnapshot {
    return {
      pluginDir: this.pluginDir,
      themeDir: this.themeDir,
      plugins: [...this.plugins],
      customThemes: [...this.customThemes],
      commands: [...this.commands],
      themes: [...this.themes],
      panels: [...this.panels],
      logs: [...this.logs],
    };
  }

  private async applyPayload(payload: ServerExtensionsPayload, seq: number): Promise<void> {
    if (seq !== this.loadSeq) return;

    const nextCustomThemes = Array.isArray(payload.themes) ? payload.themes : [];
    registerCustomThemeDefinitions(nextCustomThemes);

    const nextPlugins: LoadedPluginRecord[] = [];
    const nextCommands: PluginCommandContribution[] = [];
    const nextThemes: PluginThemeContribution[] = [];
    const nextPanels: PluginPanelContribution[] = [];
    const nextBeforeCompile: BeforeCompileHook[] = [];
    const nextDidSave: DidSaveHook[] = [];
    const activationLogs: string[] = [];

    const upsertById = <T extends { id: string }>(arr: T[], entry: T) => {
      const idx = arr.findIndex((x) => x.id === entry.id);
      if (idx >= 0) arr[idx] = entry;
      else arr.push(entry);
    };

    for (const item of payload.plugins ?? []) {
      if (seq !== this.loadSeq) return;
      const id = item.manifest.id ?? "unknown.plugin";
      const record: LoadedPluginRecord = {
        id,
        name: item.manifest.name ?? id,
        version: item.manifest.version ?? "1.0.0",
        description: item.manifest.description ?? "",
        sourcePath: item.sourcePath,
        active: false,
        removable: item.removable ?? true,
      };

      try {
        const blob = new Blob([item.code], { type: "text/javascript" });
        const blobUrl = URL.createObjectURL(blob);
        try {
          const mod = (await import(/* @vite-ignore */ blobUrl)) as {
            activate?: (api: unknown) => void;
          };
          if (seq !== this.loadSeq) return;

          if (typeof mod.activate === "function") {
            const api = {
              registerCommand: (cmd: Omit<PluginCommandContribution, "pluginId">) => {
                upsertById(nextCommands, { ...cmd, pluginId: id });
                if (seq === this.loadSeq && nextPlugins.length === payload.plugins.length) {
                  upsertById(this.commands, { ...cmd, pluginId: id });
                  this.emit();
                }
              },
              registerTheme: (theme: Omit<PluginThemeContribution, "pluginId">) => {
                upsertById(nextThemes, { ...theme, pluginId: id });
                if (seq === this.loadSeq && nextPlugins.length === payload.plugins.length) {
                  upsertById(this.themes, { ...theme, pluginId: id });
                  this.emit();
                }
              },
              registerSidebarPanel: (panel: Omit<PluginPanelContribution, "pluginId">) => {
                upsertById(nextPanels, { ...panel, pluginId: id });
                if (seq === this.loadSeq && nextPlugins.length === payload.plugins.length) {
                  upsertById(this.panels, { ...panel, pluginId: id });
                  this.emit();
                }
              },
              updatePanel: (panelId: string, data: PluginPanelData) => {
                for (let i = 0; i < nextPanels.length; i++) {
                  if (nextPanels[i].id === panelId) nextPanels[i] = { ...nextPanels[i], data };
                }
                if (seq === this.loadSeq) {
                  this.panels = this.panels.map((p) => (p.id === panelId ? { ...p, data } : p));
                  this.emit();
                }
              },
              openSidebarPanel: (panelId: string) => {
                this.openPanelCallback?.(panelId);
              },
              onBeforeCompile: (hook: BeforeCompileHook) => {
                nextBeforeCompile.push(hook);
              },
              onDidSave: (hook: DidSaveHook) => {
                nextDidSave.push(hook);
              },
              notify: (msg: string) => {
                this.logs.unshift(`[${id}] ${msg}`);
                if (this.logs.length > 50) this.logs.length = 50;
                this.notifyCallback?.(msg);
                this.emit();
              },
              log: (msg: string) => {
                this.logs.unshift(`[${id}] ${msg}`);
                if (this.logs.length > 50) this.logs.length = 50;
                this.emit();
              },
            };
            mod.activate(api);
            record.active = true;
            activationLogs.unshift(`[${id}] Activated from ${item.sourcePath}`);
          } else {
            record.error = "Missing exported activate(api) function";
          }
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      } catch (err) {
        record.error = err instanceof Error ? err.message : String(err);
      }
      upsertById(nextPlugins, record);
    }

    if (seq !== this.loadSeq) return;

    this.pluginDir = payload.pluginDir || "~/.abuya-ide/plugins";
    this.themeDir = payload.themeDir || "~/.abuya-ide/themes";
    this.plugins = nextPlugins;
    this.customThemes = nextCustomThemes;
    this.commands = nextCommands;
    this.themes = nextThemes;
    this.panels = nextPanels;
    this.beforeCompileHooks = nextBeforeCompile;
    this.didSaveHooks = nextDidSave;
    this.logs = [...activationLogs, ...this.logs].slice(0, 50);
    this.emit();
  }

  async loadFromServer(force = false): Promise<void> {
    if (this.inflightLoad && !force) {
      return this.inflightLoad;
    }

    const seq = ++this.loadSeq;
    const run = (async () => {
      const res = await fetch("/api/ide/plugins");
      if (!res.ok || seq !== this.loadSeq) return;

      const payload = (await res.json()) as ServerExtensionsPayload;
      await this.applyPayload(payload, seq);
    })().finally(() => {
      if (this.inflightLoad === run) {
        this.inflightLoad = null;
      }
    });

    this.inflightLoad = run;
    return run;
  }

  async installFromUrl(
    url: string,
    kind: "auto" | "plugin" | "theme" = "auto",
  ): Promise<ExtensionInstallOutcome> {
    const res = await fetch("/api/ide/extensions/install-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, kind }),
    });
    const data = (await res.json()) as ExtensionInstallOutcome & {
      error?: string;
      state?: ServerExtensionsPayload;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Failed to download extension/theme from URL.");
    }
    if (data.state) {
      const seq = ++this.loadSeq;
      await this.applyPayload(data.state, seq);
    } else {
      await this.loadFromServer(true);
    }
    return {
      ok: true,
      message: data.message,
      installedPlugins: data.installedPlugins ?? [],
      installedThemes: data.installedThemes ?? [],
    };
  }

  async installFromLocalFiles(
    fileList: FileList | File[],
    kind: "auto" | "plugin" | "theme" = "auto",
  ): Promise<ExtensionInstallOutcome> {
    const arr = Array.from(fileList);
    if (arr.length === 0) {
      throw new Error("No files selected.");
    }
    const payloadFiles = await Promise.all(
      arr.map(async (f) => ({
        name: f.name,
        base64: arrayBufferToBase64(await f.arrayBuffer()),
      })),
    );
    const res = await fetch("/api/ide/extensions/install-local", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files: payloadFiles, kind }),
    });
    const data = (await res.json()) as ExtensionInstallOutcome & {
      error?: string;
      state?: ServerExtensionsPayload;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Failed to install local file(s).");
    }
    if (data.state) {
      const seq = ++this.loadSeq;
      await this.applyPayload(data.state, seq);
    } else {
      await this.loadFromServer(true);
    }
    return {
      ok: true,
      message: data.message,
      installedPlugins: data.installedPlugins ?? [],
      installedThemes: data.installedThemes ?? [],
    };
  }

  async uninstallPlugin(pluginId: string): Promise<void> {
    const res = await fetch(`/api/ide/extensions/plugin/${encodeURIComponent(pluginId)}`, {
      method: "DELETE",
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; state?: ServerExtensionsPayload } | null;
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || "Failed to uninstall plugin.");
    }
    if (data.state) {
      const seq = ++this.loadSeq;
      await this.applyPayload(data.state, seq);
    } else {
      await this.loadFromServer(true);
    }
  }

  async uninstallTheme(themeId: string): Promise<void> {
    const res = await fetch(`/api/ide/extensions/theme/${encodeURIComponent(themeId)}`, {
      method: "DELETE",
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; state?: ServerExtensionsPayload } | null;
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || "Failed to uninstall theme.");
    }
    if (data.state) {
      const seq = ++this.loadSeq;
      await this.applyPayload(data.state, seq);
    } else {
      await this.loadFromServer(true);
    }
  }

  runBeforeCompile(filePath: string, code: string): ParsedDiagnostic[] {
    const out: ParsedDiagnostic[] = [];
    for (const hook of this.beforeCompileHooks) {
      try {
        const res = hook({ filePath, code });
        if (res && Array.isArray(res.diagnostics)) {
          res.diagnostics.forEach((d, idx) => {
            out.push({
              id: `plugin:${filePath}:${d.line}:${d.code}:${idx}`,
              file: filePath,
              line: d.line,
              col: d.col,
              code: d.code,
              severity: d.severity,
              message: d.message,
              source: "plugin",
            });
          });
        }
      } catch {
        // Isolate plugin hook failures
      }
    }
    return out;
  }

  runDidSave(filePath: string, code: string): void {
    for (const hook of this.didSaveHooks) {
      try {
        hook({ filePath, code });
      } catch {
        // Isolate plugin hook failures
      }
    }
  }
}

export const pluginManager = new SandboxedPluginManager();
