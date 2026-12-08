"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const node_child_process_1 = require("node:child_process");
const node_path_1 = __importDefault(require("node:path"));
let mainWindow = null;
let serverProc = null;
function createWindow(port) {
    mainWindow = new electron_1.BrowserWindow({
        width: 1480,
        height: 920,
        minWidth: 1024,
        minHeight: 680,
        backgroundColor: "#0B0D10",
        titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
        trafficLightPosition: { x: 14, y: 11 },
        show: false,
        webPreferences: {
            preload: node_path_1.default.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    mainWindow.once("ready-to-show", () => {
        mainWindow?.show();
    });
    void mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}
function startEmbeddedBackend() {
    const port = Number(process.env.ABUYA_IDE_PORT || 3000);
    const isDev = process.env.NODE_ENV !== "production";
    if (isDev) {
        return Promise.resolve(port);
    }
    return new Promise((resolve) => {
        const serverEntry = node_path_1.default.resolve(__dirname, "..", "dist", "server.js");
        serverProc = (0, node_child_process_1.spawn)(process.execPath, [serverEntry], {
            env: { ...process.env, PORT: String(port), NODE_ENV: "production" },
            stdio: "ignore",
        });
        setTimeout(() => resolve(port), 600);
    });
}
electron_1.ipcMain.handle("abuya:open-workspace", async () => {
    const res = await electron_1.dialog.showOpenDialog({
        properties: ["openDirectory"],
        title: "Open Abuya Workspace",
    });
    if (res.canceled || res.filePaths.length === 0)
        return null;
    return res.filePaths[0];
});
electron_1.ipcMain.handle("abuya:win-minimize", () => {
    mainWindow?.minimize();
});
electron_1.ipcMain.handle("abuya:win-maximize", () => {
    if (!mainWindow)
        return;
    if (mainWindow.isMaximized())
        mainWindow.unmaximize();
    else
        mainWindow.maximize();
});
electron_1.ipcMain.handle("abuya:win-close", () => {
    mainWindow?.close();
});
electron_1.app.whenReady().then(async () => {
    const port = await startEmbeddedBackend();
    createWindow(port);
    electron_1.app.on("activate", () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0) {
            createWindow(port);
        }
    });
});
electron_1.app.on("window-all-closed", () => {
    if (serverProc) {
        serverProc.kill();
        serverProc = null;
    }
    if (process.platform !== "darwin") {
        electron_1.app.quit();
    }
});
