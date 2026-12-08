declare module "electron" {
  export interface ContextBridge {
    exposeInMainWorld(apiKey: string, api: unknown): void;
  }
  export interface IpcRenderer {
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void;
    removeListener(channel: string, listener: (...args: unknown[]) => void): void;
  }
  export interface IpcMain {
    handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
  }
  export class BrowserWindow {
    constructor(options: Record<string, unknown>);
    loadURL(url: string): Promise<void>;
    loadFile(filePath: string): Promise<void>;
    minimize(): void;
    maximize(): void;
    unmaximize(): void;
    isMaximized(): boolean;
    close(): void;
    once(event: string, listener: () => void): void;
    show(): void;
    static getAllWindows(): BrowserWindow[];
  }
  export const app: {
    whenReady(): Promise<void>;
    quit(): void;
    on(event: string, listener: (...args: unknown[]) => void): void;
  };
  export const dialog: {
    showOpenDialog(options: Record<string, unknown>): Promise<{ canceled: boolean; filePaths: string[] }>;
  };
  export const contextBridge: ContextBridge;
  export const ipcRenderer: IpcRenderer;
  export const ipcMain: IpcMain;
}
