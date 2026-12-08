import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

let mainWindow: BrowserWindow | null = null;
let serverProc: ChildProcess | null = null;

function createWindow(port: number) {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#0B0D10",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 14, y: 11 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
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

function startEmbeddedBackend(): Promise<number> {
  const port = Number(process.env.ABUYA_IDE_PORT || 3000);
  const isDev = process.env.NODE_ENV !== "production";
  if (isDev) {
    return Promise.resolve(port);
  }
  return new Promise((resolve) => {
    const serverEntry = path.resolve(__dirname, "..", "dist", "server.js");
    serverProc = spawn(process.execPath, [serverEntry], {
      env: { ...process.env, PORT: String(port), NODE_ENV: "production" },
      stdio: "ignore",
    });
    setTimeout(() => resolve(port), 600);
  });
}

ipcMain.handle("abuya:open-workspace", async () => {
  const res = await dialog.showOpenDialog({
    properties: ["openDirectory"],
    title: "Open Abuya Workspace",
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  return res.filePaths[0];
});

ipcMain.handle("abuya:win-minimize", () => {
  mainWindow?.minimize();
});

ipcMain.handle("abuya:win-maximize", () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});

ipcMain.handle("abuya:win-close", () => {
  mainWindow?.close();
});

app.whenReady().then(async () => {
  const port = await startEmbeddedBackend();
  createWindow(port);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(port);
    }
  });
});

app.on("window-all-closed", () => {
  if (serverProc) {
    serverProc.kill();
    serverProc = null;
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});
