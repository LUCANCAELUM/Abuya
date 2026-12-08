import type { ParsedDiagnostic } from "../language/errorParser";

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
  error?: string;
}

type BeforeCompileHook = (payload: {
  filePath: string;
  code: string;
}) => { diagnostics?: Array<Omit<ParsedDiagnostic, "id" | "file" | "source">> } | void;

type DidSaveHook = (payload: { filePath: string; code: string }) => void;

export interface PluginHostSnapshot {
  pluginDir: string;
  plugins: LoadedPluginRecord[];
  commands: PluginCommandContribution[];
  themes: PluginThemeContribution[];
  panels: PluginPanelContribution[];
  logs: string[];
}

export class SandboxedPluginManager {
  private pluginDir = "~/.abuya-ide/plugins";
  private plugins: LoadedPluginRecord[] = [];
  private commands: PluginCommandContribution[] = [];
  private themes: PluginThemeContribution[] = [];
  private panels: PluginPanelContribution[] = [];
  private beforeCompileHooks: BeforeCompileHook[] = [];
  private didSaveHooks: DidSaveHook[] = [];
  private logs: string[] = [];
  private listeners = new Set<() => void>();
  private openPanelCallback?: (panelId: string) => void;
  private notifyCallback?: (message: string) => void;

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
      plugins: [...this.plugins],
      commands: [...this.commands],
      themes: [...this.themes],
      panels: [...this.panels],
      logs: [...this.logs],
    };
  }

  async loadFromServer(): Promise<void> {
    this.plugins = [];
    this.commands = [];
    this.themes = [];
    this.panels = [];
    this.beforeCompileHooks = [];
    this.didSaveHooks = [];

    const res = await fetch("/api/ide/plugins");
    if (!res.ok) return;
    const payload = (await res.json()) as {
      pluginDir: string;
      plugins: Array<{
        manifest: {
          id?: string;
          name?: string;
          version?: string;
          description?: string;
        };
        code: string;
        sourcePath: string;
      }>;
    };

    this.pluginDir = payload.pluginDir || "~/.abuya-ide/plugins";

    for (const item of payload.plugins) {
      const id = item.manifest.id ?? "unknown.plugin";
      const record: LoadedPluginRecord = {
        id,
        name: item.manifest.name ?? id,
        version: item.manifest.version ?? "1.0.0",
        description: item.manifest.description ?? "",
        sourcePath: item.sourcePath,
        active: false,
      };

      try {
        const blob = new Blob([item.code], { type: "text/javascript" });
        const blobUrl = URL.createObjectURL(blob);
        try {
          const mod = (await import(/* @vite-ignore */ blobUrl)) as {
            activate?: (api: unknown) => void;
          };
          if (typeof mod.activate === "function") {
            const api = this.createScopedApi(id);
            mod.activate(api);
            record.active = true;
            this.logs.unshift(`[${id}] Activated from ${item.sourcePath}`);
          } else {
            record.error = "Missing exported activate(api) function";
          }
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      } catch (err) {
        record.error = err instanceof Error ? err.message : String(err);
      }
      this.plugins.push(record);
    }

    this.emit();
  }

  private createScopedApi(pluginId: string) {
    return {
      registerCommand: (cmd: Omit<PluginCommandContribution, "pluginId">) => {
        this.commands.push({ ...cmd, pluginId });
        this.emit();
      },
      registerTheme: (theme: Omit<PluginThemeContribution, "pluginId">) => {
        this.themes.push({ ...theme, pluginId });
        this.emit();
      },
      registerSidebarPanel: (panel: Omit<PluginPanelContribution, "pluginId">) => {
        this.panels.push({ ...panel, pluginId });
        this.emit();
      },
      updatePanel: (panelId: string, data: PluginPanelData) => {
        this.panels = this.panels.map((p) => (p.id === panelId ? { ...p, data } : p));
        this.emit();
      },
      openSidebarPanel: (panelId: string) => {
        this.openPanelCallback?.(panelId);
      },
      onBeforeCompile: (hook: BeforeCompileHook) => {
        this.beforeCompileHooks.push(hook);
      },
      onDidSave: (hook: DidSaveHook) => {
        this.didSaveHooks.push(hook);
      },
      notify: (msg: string) => {
        this.logs.unshift(`[${pluginId}] ${msg}`);
        this.notifyCallback?.(msg);
        this.emit();
      },
      log: (msg: string) => {
        this.logs.unshift(`[${pluginId}] ${msg}`);
        if (this.logs.length > 50) this.logs.length = 50;
        this.emit();
      },
    };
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
