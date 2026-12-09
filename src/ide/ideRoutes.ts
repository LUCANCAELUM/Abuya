import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocketServer } from "ws";
import { visualizeAbuyaAst } from "../abuya/lang/ast_visualizer.js";
import { compileAndRunAbuya } from "../abuya/lang/pkg.js";

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "dist-electron", "target", ".aistudio"]);

interface FileEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileEntry[];
}

function listWorkspaceTree(rootDir: string, dirPath: string, depth = 0): FileEntry[] {
  if (depth > 3 || !fs.existsSync(dirPath)) return [];
  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((d) => !IGNORED_DIRS.has(d.name) && !d.name.startsWith("."))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));

  return entries.map((ent) => {
    const abs = path.join(dirPath, ent.name);
    const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
    if (ent.isDirectory()) {
      return {
        name: ent.name,
        path: rel,
        type: "dir",
        children: listWorkspaceTree(rootDir, abs, depth + 1),
      };
    }
    return { name: ent.name, path: rel, type: "file" };
  });
}

function resolveSafePath(rootDir: string, relPath: string): string | null {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const resolved = path.resolve(rootDir, normalized);
  if (!resolved.startsWith(path.resolve(rootDir))) return null;
  return resolved;
}

export function createIdeRouter(rootDir: string): express.Router {
  const router = express.Router();

  router.get("/files", (_req, res) => {
    res.status(200).json({ tree: listWorkspaceTree(rootDir, rootDir) });
  });

  router.get("/file", (req, res) => {
    const rel = typeof req.query.path === "string" ? req.query.path : "";
    const abs = resolveSafePath(rootDir, rel);
    if (!abs || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.status(404).json({ error: "File not found" });
      return;
    }
    res.status(200).json({ path: rel, content: fs.readFileSync(abs, "utf8") });
  });

  router.post("/file", (req, res) => {
    const { path: rel, content } = req.body ?? {};
    if (typeof rel !== "string" || typeof content !== "string") {
      res.status(400).json({ error: "Invalid path or content" });
      return;
    }
    const abs = resolveSafePath(rootDir, rel);
    if (!abs) {
      res.status(403).json({ error: "Forbidden path" });
      return;
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
    res.status(200).json({ ok: true, path: rel });
  });

  router.post("/inspect", (req, res) => {
    const { code, mode, title } = req.body ?? {};
    if (typeof code !== "string") {
      res.status(400).json({ error: "Missing code string" });
      return;
    }
    const ast = visualizeAbuyaAst(code, {
      mode: mode === "aby" || mode === "abu" ? mode : "auto",
      title: typeof title === "string" ? title : "ABUYA Abstract Syntax Tree",
    });
    const pipeline = compileAndRunAbuya(code, { target: "all" });
    res.status(200).json(
      JSON.parse(
        JSON.stringify(
          {
            ok: pipeline.ok,
            ast,
            ssaText: pipeline.ssaText ?? "",
            ssaSvg: pipeline.ssaSvg ?? "",
            ssaDot: pipeline.ssaDot ?? "",
            ssaStats: pipeline.ssa?.stats ?? null,
            mirText: pipeline.mirText ?? "",
            execution: pipeline.execution ?? null,
            diagnostics: [
              ...pipeline.lexErrors,
              ...pipeline.parseErrors,
              ...pipeline.semanticDiagnostics,
            ],
          },
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
        ),
      ),
    );
  });

  return router;
}

export function attachIdePtyWebSocket(server: http.Server, _rootDir: string): void {
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    if (req.url && req.url.startsWith("/api/ide/pty")) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.send("Abuya Studio Console connected.\r\n");
        ws.on("message", (msg) => {
          ws.send(String(msg));
        });
      });
    }
  });
}
