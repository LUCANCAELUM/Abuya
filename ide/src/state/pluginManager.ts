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
      plugins: [...this.plugins],
      commands: [...this.commands],
      themes: [...this.themes],
      panels: [...this.panels],
      logs: [...this.logs],
    };
  }

  async loadFromServer(force = false): Promise<void> {
    if (this.inflightLoad && !force) {
      return this.inflightLoad;
    }

    const seq = ++this.loadSeq;
    const run = (async () => {
      const res = await fetch("/api/ide/plugins");
      if (!res.ok || seq !== this.loadSeq) return;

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
      if (seq !== this.loadSeq) return;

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

      for (const item of payload.plugins) {
        if (seq !== this.loadSeq) return;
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
      this.plugins = nextPlugins;
      this.commands = nextCommands;
      this.themes = nextThemes;
      this.panels = nextPanels;
      this.beforeCompileHooks = nextBeforeCompile;
      this.didSaveHooks = nextDidSave;
      this.logs = [...activationLogs, ...this.logs].slice(0, 50);
      this.emit();
    })().finally(() => {
      if (this.inflightLoad === run) {
        this.inflightLoad = null;
      }
    });

    this.inflightLoad = run;
    return run;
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
