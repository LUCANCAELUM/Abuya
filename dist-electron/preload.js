"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const bridge = {
    isElectron: true,
    platform: process.platform,
    openWorkspaceFolder: () => electron_1.ipcRenderer.invoke("abuya:open-workspace"),
    minimizeWindow: () => electron_1.ipcRenderer.invoke("abuya:win-minimize"),
    maximizeWindow: () => electron_1.ipcRenderer.invoke("abuya:win-maximize"),
    closeWindow: () => electron_1.ipcRenderer.invoke("abuya:win-close"),
};
electron_1.contextBridge.exposeInMainWorld("abuyaDesktop", bridge);
