import { contextBridge, ipcRenderer } from "electron";

export interface AbuyaDesktopBridge {
  isElectron: true;
  platform: string;
  openWorkspaceFolder: () => Promise<string | null>;
  minimizeWindow: () => Promise<void>;
  maximizeWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
}

const bridge: AbuyaDesktopBridge = {
  isElectron: true,
  platform: process.platform,
  openWorkspaceFolder: () => ipcRenderer.invoke("abuya:open-workspace") as Promise<string | null>,
  minimizeWindow: () => ipcRenderer.invoke("abuya:win-minimize") as Promise<void>,
  maximizeWindow: () => ipcRenderer.invoke("abuya:win-maximize") as Promise<void>,
  closeWindow: () => ipcRenderer.invoke("abuya:win-close") as Promise<void>,
};

contextBridge.exposeInMainWorld("abuyaDesktop", bridge);
