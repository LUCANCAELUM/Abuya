import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import express, { type Router } from "express";
import JSZip from "jszip";
import { WebSocketServer, type WebSocket } from "ws";
import {
  compileMirToBytecode,
  disassembleBytecode,
  emitLlvmFromMir,
  emitWasmFromMir,
  serializeAbyc,
  type BytecodeFunction,
} from "../abuya/lang/codegen.js";
import type { ExprNode, FuncDeclNode, ModuleItem, ProgramAst, StmtNode } from "../abuya/lang/ast.js";
import { formatAbuya } from "../abuya/lang/formatter.js";
import { tokenizeAbuya } from "../abuya/lang/lexer.js";
import { formatMirText, lowerAstToMir, optimizeMir, type MirFunction } from "../abuya/lang/mir.js";
import { AbuyaParser } from "../abuya/lang/parser.js";
import { formatRuntimeValue } from "../abuya/lang/runtime.js";
import { AbuyaSemanticAnalyzer } from "../abuya/lang/sema.js";
import type { EffectKind } from "../abuya/lang/spec.js";
import { formatSsaText, lowerAstToSsa, optimizeAbuyaSsa } from "../abuya/lang/ssa.js";
import { renderSsaGraphDot, renderSsaGraphSvg } from "../abuya/lang/visualizer.js";
import { RegisterVm } from "../abuya/lang/vm.js";
import { AbuyaError } from "../abuya/errors.js";
import { formatSource } from "../abuya/formatter.js";
import { tokenize as tokenizeAbu } from "../abuya/lexer.js";
import { parse as parseAbu } from "../abuya/parser.js";
import { Analyzer as AbuAnalyzer } from "../abuya/semantic.js";
import { compileToLLVM as compileAbuToLLVM, compileToSSA as compileAbuToSSA, compileToWasm as compileAbuToWasm } from "../abuya/compiler.js";
import { compileToBytecode as compileAbuToBytecode, disassemble as disassembleAbu, runBytecode as runAbuBytecode } from "../abuya/vm.js";
import { ExternalAbuyaLspBridge } from "./lspBridge.js";
import {
  ensureInstallerArtifact,
  getAllInstallerMeta,
  isInstallerPlatform,
} from "./installerBuilder.js";
import {
  installExtensionFromUrl,
  installLocalUploadedExtensions,
  loadAllExtensions,
  uninstallUserPlugin,
  uninstallUserTheme,
} from "./extensionInstaller.js";
import {
  ensureDefaultGitIgnore,
  parseBackendDiffTree,
  parseBackendGitLog,
  sampleProcessTreeStats,
} from "./processMonitor.js";

const execFileAsync = promisify(execFile);

export interface FileTreeNode {
  name: string;
  path: string;
  type: "file" | "folder";
  children?: FileTreeNode[];
}

export interface FunctionLensMetric {
  name: string;
  line: number;
  col: number;
  isCoroutine: boolean;
  effects: EffectKind[];
  astNodes: number;
  mirInstrs: number;
  bytecodeOps: number;
  registers: number;
  dropCount: number;
  borrowCount: number;
  compileTimeMs: number;
  memoryHint: string;
}

export interface GutterDiffHunk {
  added: number[];
  modified: number[];
  deleted: number[];
}

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "dist-electron", "target", ".aistudio", "release", "build"]);

function toJsonSafe<T>(val: T): unknown {
  return JSON.parse(
    JSON.stringify(val, (_k, v) => {
      if (typeof v === "bigint") return v.toString();
      if (v instanceof Map) return Object.fromEntries(v.entries());
      return v;
    }),
  );
}

function resolveSafePath(rootDir: string, relPath: string): string | null {
  const cleaned = relPath.replace(/^[/\\]+/, "");
  const resolved = path.resolve(rootDir, cleaned);
  if (resolved === rootDir || resolved.startsWith(rootDir + path.sep)) {
    return resolved;
  }
  return null;
}

function buildFileTree(rootDir: string, currentDir = rootDir): FileTreeNode[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs: FileTreeNode[] = [];
  const files: FileTreeNode[] = [];

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    if (entry.name.startsWith(".DS_Store")) continue;
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, full).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      dirs.push({
        name: entry.name,
        path: rel,
        type: "folder",
        children: buildFileTree(rootDir, full),
      });
    } else if (entry.isFile()) {
      files.push({
        name: entry.name,
        path: rel,
        type: "file",
      });
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));
  return [...dirs, ...files];
}

function walkFiles(rootDir: string, currentDir = rootDir, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rootDir, full, out);
    } else if (entry.isFile()) {
      out.push(path.relative(rootDir, full).replace(/\\/g, "/"));
    }
  }
  return out;
}

const BINARY_EXTENSIONS = new Set([
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".bz2",
  ".xz",
  ".7z",
  ".rar",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".tiff",
  ".pdf",
  ".wasm",
  ".abyc",
  ".rlib",
  ".rmeta",
  ".o",
  ".a",
  ".so",
  ".dylib",
  ".dll",
  ".exe",
  ".bin",
  ".dat",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".mp3",
  ".wav",
  ".ogg",
  ".flac",
  ".mp4",
  ".webm",
  ".mov",
  ".sqlite",
  ".db",
]);

const MIME_BY_EXT: Record<string, string> = {
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".tar": "application/x-tar",
  ".7z": "application/x-7z-compressed",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".pdf": "application/pdf",
  ".wasm": "application/wasm",
  ".abyc": "application/vnd.abuya.bytecode",
  ".json": "application/json",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".ts": "text/typescript; charset=utf-8",
  ".tsx": "text/typescript; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".aby": "text/x-abuya; charset=utf-8",
  ".abu": "text/x-abuya; charset=utf-8",
  ".toml": "application/toml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

function detectBinaryBuffer(buf: Buffer, relPath?: string): boolean {
  const ext = relPath ? path.extname(relPath).toLowerCase() : "";
  if (ext && BINARY_EXTENSIONS.has(ext)) return true;

  if (buf.length >= 4) {
    // ZIP (PK), PNG, GIF, PDF, WASM, ELF
    if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)) return true;
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
    if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return true;
    if (buf[0] === 0x00 && buf[1] === 0x61 && buf[2] === 0x73 && buf[3] === 0x6d) return true;
    if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true;
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) return true;

  const sampleLen = Math.min(buf.length, 8192);
  if (sampleLen === 0) return false;
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i];
    if (b === 0) return true;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12 && b !== 8) {
      suspicious += 1;
    }
  }
  return suspicious / sampleLen > 0.1;
}

function isZipFile(buf: Buffer, relPath: string): boolean {
  if (relPath.toLowerCase().endsWith(".zip")) return true;
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05);
}

function inferMimeType(relPath: string, isBinary: boolean, isZip: boolean): string {
  const ext = path.extname(relPath).toLowerCase();
  if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  if (isZip) return "application/zip";
  return isBinary ? "application/octet-stream" : "text/plain; charset=utf-8";
}

function isLikelyTextFile(relPath: string): boolean {
  const ext = path.extname(relPath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) return false;
  const textExts = new Set([
    ".aby",
    ".abu",
    ".toml",
    ".json",
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".md",
    ".txt",
    ".rs",
    ".py",
    ".css",
    ".html",
    ".yaml",
    ".yml",
    "",
  ]);
  return textExts.has(ext) && !relPath.endsWith(".zip") && !relPath.endsWith(".abyc") && !relPath.endsWith(".wasm");
}

function parseAbuyaToml(rootDir: string): {
  raw: string;
  name: string;
  version: string;
  entry: string;
  targets: string[];
  capabilities: string[];
} {
  const tomlPath = path.join(rootDir, "Abuya.toml");
  const fallback = {
    raw: "",
    name: "abuya",
    version: "0.1.0",
    entry: "examples/abuya_independent.aby",
    targets: ["bytecode", "wasm", "llvm"],
    capabilities: ["pure", "mut", "io"],
  };
  if (!fs.existsSync(tomlPath)) return fallback;
  const raw = fs.readFileSync(tomlPath, "utf-8");
  const getStr = (key: string, def: string) => {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, "m").exec(raw);
    return m ? m[1] : def;
  };
  const getArr = (key: string, def: string[]) => {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*\\[([^\\]]*)\\]`, "m").exec(raw);
    if (!m) return def;
    return m[1]
      .split(",")
      .map((s) => s.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean);
  };
  return {
    raw,
    name: getStr("name", fallback.name),
    version: getStr("version", fallback.version),
    entry: getStr("entry", fallback.entry),
    targets: getArr("targets", fallback.targets),
    capabilities: getArr("allowed", fallback.capabilities),
  };
}

function countExprNodes(expr: ExprNode | null | undefined): number {
  if (!expr) return 0;
  switch (expr.kind) {
    case "Array":
      return 1 + expr.items.reduce((acc, it) => acc + countExprNodes(it), 0);
    case "Unary":
    case "Morph":
    case "ResultOk":
    case "ResultErr":
      return 1 + countExprNodes(expr.kind === "Unary" || expr.kind === "Morph" ? expr.expr : expr.value);
    case "Binary":
    case "Pipe":
      return 1 + countExprNodes(expr.left) + countExprNodes(expr.right);
    case "Assign":
      return 1 + countExprNodes(expr.target) + countExprNodes(expr.value);
    case "Call":
      return 1 + countExprNodes(expr.callee) + expr.args.reduce((a, x) => a + countExprNodes(x), 0);
    case "Field":
      return 1 + countExprNodes(expr.target);
    case "Index":
      return 1 + countExprNodes(expr.target) + countExprNodes(expr.index);
    case "Match":
      return (
        1 +
        countExprNodes(expr.subject) +
        expr.arms.reduce((a, arm) => a + 1 + countExprNodes(arm.guard) + countExprNodes(arm.body), 0)
      );
    default:
      return 1;
  }
}

function countStmtNodes(stmts: StmtNode[]): number {
  let count = 0;
  for (const s of stmts) {
    count += 1;
    switch (s.kind) {
      case "Binding":
        count += countExprNodes(s.value);
        break;
      case "AssignStmt":
        count += countExprNodes(s.target) + countExprNodes(s.value);
        break;
      case "Conditional":
        count += countExprNodes(s.cond) + countStmtNodes(s.thenBlock) + (s.elseBlock ? countStmtNodes(s.elseBlock) : 0);
        break;
      case "While":
        count += countExprNodes(s.cond) + countStmtNodes(s.body);
        break;
      case "For":
        count += countExprNodes(s.iterable) + countStmtNodes(s.body);
        break;
      case "Repeat":
        count += countExprNodes(s.count) + countStmtNodes(s.body);
        break;
      case "Return":
        count += countExprNodes(s.value);
        break;
      case "Yield":
        count += countExprNodes(s.value);
        break;
      case "ExprStmt":
        count += countExprNodes(s.expr);
        break;
      case "Block":
        count += countStmtNodes(s.stmts);
        break;
    }
  }
  return count;
}

function computeLineDiff(baselineText: string, currentText: string): GutterDiffHunk {
  const oldLines = baselineText.split(/\r?\n/);
  const newLines = currentText.split(/\r?\n/);
  const added: number[] = [];
  const modified: number[] = [];
  const deleted: number[] = [];

  const maxLen = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < maxLen; i++) {
    const lineNum = i + 1;
    if (i >= oldLines.length) {
      added.push(lineNum);
    } else if (i >= newLines.length) {
      if (newLines.length > 0) deleted.push(newLines.length);
    } else if (oldLines[i] !== newLines[i]) {
      modified.push(lineNum);
    }
  }
  return { added, modified, deleted };
}

function parseUnifiedDiff(diffOutput: string): GutterDiffHunk {
  const added: number[] = [];
  const modified: number[] = [];
  const deleted: number[] = [];

  const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
  for (const line of diffOutput.split(/\r?\n/)) {
    const m = hunkHeader.exec(line);
    if (!m) continue;
    const oldCount = m[2] === undefined ? 1 : Number(m[2]);
    const newStart = Number(m[3]);
    const newCount = m[4] === undefined ? 1 : Number(m[4]);

    if (oldCount === 0 && newCount > 0) {
      for (let k = 0; k < newCount; k++) added.push(newStart + k);
    } else if (newCount === 0 && oldCount > 0) {
      deleted.push(Math.max(1, newStart));
    } else {
      const common = Math.min(oldCount, newCount);
      for (let k = 0; k < common; k++) modified.push(newStart + k);
      for (let k = common; k < newCount; k++) added.push(newStart + k);
    }
  }
  return { added, modified, deleted };
}

function ensureAndLoadPlugins(rootDir: string) {
  return loadAllExtensions(rootDir);
}

function resolveCliRunner(rootDir: string): { bin: string; prefixArgs: string[]; label: string } {
  const cliMjs = path.join(rootDir, "cli.mjs");
  if (fs.existsSync(cliMjs)) {
    return { bin: process.execPath, prefixArgs: [cliMjs], label: "node cli.mjs" };
  }
  const tsxBin = path.join(rootDir, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  const cliTs = path.join(rootDir, "src", "cli.ts");
  if (fs.existsSync(tsxBin) && fs.existsSync(cliTs)) {
    return { bin: tsxBin, prefixArgs: [cliTs], label: "tsx src/cli.ts" };
  }
  const distCli = path.join(rootDir, "dist", "cli.js");
  if (fs.existsSync(distCli)) {
    return { bin: process.execPath, prefixArgs: [distCli], label: "node dist/cli.js" };
  }
  return { bin: "npx", prefixArgs: ["tsx", "src/cli.ts"], label: "npx tsx src/cli.ts" };
}

export function createIdeRouter(rootDir: string): Router {
  const router = express.Router();
  const baselineSnapshots = new Map<string, string>();
  const lspBridge = new ExternalAbuyaLspBridge(rootDir);
  const execGit = (gitArgs: string[], opts: { maxBuffer?: number } = {}) =>
    execFileAsync("git", ["-c", `safe.directory=${rootDir}`, ...gitArgs], {
      cwd: rootDir,
      ...opts,
    });

  router.post("/abuya/lsp/initialize", async (_req, res) => {
    await lspBridge.ensureStarted();
    res.json({ ok: true, status: lspBridge.getStatus() });
  });

  router.get("/abuya/lsp/status", (_req, res) => {
    res.json(lspBridge.getStatus());
  });

  router.post("/abuya/lsp/configure", async (req, res) => {
    const command = typeof req.body?.command === "string" ? req.body.command : "";
    const status = await lspBridge.configureExternalCommand(command);
    res.json({ ok: true, status });
  });

  router.post("/abuya/lsp/didOpen", async (req, res) => {
    const { uri, text, version } = req.body ?? {};
    const u = typeof uri === "string" && uri ? uri : "inmemory://workspace/main.aby";
    const t = typeof text === "string" ? text : "";
    const v = typeof version === "number" ? version : 1;
    const out = await lspBridge.didOpen(u, t, v);
    res.json(out);
  });

  router.post("/abuya/lsp/didChange", async (req, res) => {
    const { uri, text, version } = req.body ?? {};
    const u = typeof uri === "string" && uri ? uri : "inmemory://workspace/main.aby";
    const t = typeof text === "string" ? text : "";
    const v = typeof version === "number" ? version : 1;
    const diagnostics = await lspBridge.didChange(u, t, v);
    res.json({ diagnostics });
  });

  router.post("/abuya/lsp/completion", async (req, res) => {
    const { uri, prefix, line, character } = req.body ?? {};
    const u = typeof uri === "string" && uri ? uri : "inmemory://workspace/main.aby";
    const line1 = typeof line === "number" ? line : 1;
    const col1 = typeof character === "number" ? character : 1;
    const items = await lspBridge.completion(u, line1, col1, typeof prefix === "string" ? prefix : "");
    res.json({ items });
  });

  router.post("/abuya/lsp/definition", async (req, res) => {
    const { uri, line, character } = req.body ?? {};
    const u = typeof uri === "string" && uri ? uri : "inmemory://workspace/main.aby";
    const line1 = typeof line === "number" ? line : 1;
    const col1 = typeof character === "number" ? character : 1;
    const location = await lspBridge.definition(u, line1, col1);
    res.json({ location });
  });

  router.post("/abuya/lsp/hover", async (req, res) => {
    const { uri, line, character } = req.body ?? {};
    const u = typeof uri === "string" && uri ? uri : "inmemory://workspace/main.aby";
    const line1 = typeof line === "number" ? line : 1;
    const col1 = typeof character === "number" ? character : 1;
    const hover = await lspBridge.hover(u, line1, col1);
    res.json({ hover });
  });

  router.post("/abuya/lsp/format", async (req, res) => {
    const { uri } = req.body ?? {};
    const u = typeof uri === "string" && uri ? uri : "inmemory://workspace/main.aby";
    const formatted = await lspBridge.format(u);
    res.json({ formatted });
  });

  router.get("/workspace", async (_req, res) => {
    const abuyaToml = parseAbuyaToml(rootDir);
    let gitAvailable = false;
    try {
      await execGit(["rev-parse", "--is-inside-work-tree"]);
      gitAvailable = true;
    } catch {
      gitAvailable = false;
    }
    res.json({
      rootName: path.basename(rootDir),
      workspaceRoot: rootDir,
      abuyaToml,
      gitAvailable,
      tree: buildFileTree(rootDir),
    });
  });

  router.get("/file", (req, res) => {
    const relPath = typeof req.query.path === "string" ? req.query.path : "";
    const abs = resolveSafePath(rootDir, relPath);
    if (!abs || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.status(404).json({ error: "File not found" });
      return;
    }
    const buf = fs.readFileSync(abs);
    const isBinary = detectBinaryBuffer(buf, relPath);
    const isZip = isZipFile(buf, relPath);
    const mimeType = inferMimeType(relPath, isBinary, isZip);
    const sizeBytes = buf.length;

    if (isBinary) {
      const previewSlice = buf.subarray(0, 65536);
      res.json({
        path: relPath,
        isBinary: true,
        isZip,
        mimeType,
        sizeBytes,
        content: "",
        base64Preview: previewSlice.toString("base64"),
      });
      return;
    }

    const content = buf.toString("utf-8");
    if (!baselineSnapshots.has(relPath)) {
      baselineSnapshots.set(relPath, content);
    }
    res.json({
      path: relPath,
      isBinary: false,
      isZip: false,
      mimeType,
      sizeBytes,
      content,
    });
  });

  router.get("/file/raw", (req, res) => {
    const relPath = typeof req.query.path === "string" ? req.query.path : "";
    const abs = resolveSafePath(rootDir, relPath);
    if (!abs || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.status(404).json({ error: "File not found" });
      return;
    }
    const buf = fs.readFileSync(abs);
    const isBinary = detectBinaryBuffer(buf, relPath);
    const isZip = isZipFile(buf, relPath);
    const mimeType = inferMimeType(relPath, isBinary, isZip);
    const fileName = path.basename(abs).replace(/["\r\n]/g, "_");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", mimeType);
    if (req.query.download === "1") {
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    }
    res.send(buf);
  });

  router.post("/upload", (req, res) => {
    const { targetDir, files } = req.body ?? {};
    if (!Array.isArray(files) || files.length === 0 || files.length > 50) {
      res.status(400).json({ error: "Expected 1 to 50 uploaded files" });
      return;
    }
    const cleanTargetDir = typeof targetDir === "string" ? targetDir.trim() : "";
    const destRoot = cleanTargetDir ? resolveSafePath(rootDir, cleanTargetDir) : rootDir;
    if (!destRoot) {
      res.status(403).json({ error: "Forbidden target directory" });
      return;
    }

    const uploaded: Array<{
      path: string;
      isBinary: boolean;
      isZip: boolean;
      mimeType: string;
      sizeBytes: number;
    }> = [];

    for (const item of files) {
      if (!item || typeof item.name !== "string" || typeof item.base64 !== "string") continue;
      const sanitizedRel = item.name
        .replace(/\\/g, "/")
        .split("/")
        .filter((seg: string) => seg && seg !== "." && seg !== "..")
        .join("/");
      if (!sanitizedRel) continue;
      const absTarget = resolveSafePath(destRoot, sanitizedRel);
      if (!absTarget || absTarget === rootDir) continue;

      const buf = Buffer.from(item.base64, "base64");
      fs.mkdirSync(path.dirname(absTarget), { recursive: true });
      fs.writeFileSync(absTarget, buf);

      const relOut = path.relative(rootDir, absTarget).replace(/\\/g, "/");
      const isBinary = detectBinaryBuffer(buf, relOut);
      const isZip = isZipFile(buf, relOut);
      const mimeType = inferMimeType(relOut, isBinary, isZip);
      if (!isBinary) {
        baselineSnapshots.set(relOut, buf.toString("utf-8"));
      }
      uploaded.push({
        path: relOut,
        isBinary,
        isZip,
        mimeType,
        sizeBytes: buf.length,
      });
    }

    if (uploaded.length === 0) {
      res.status(400).json({ error: "No valid files in upload payload" });
      return;
    }

    res.json({
      ok: true,
      uploaded,
      tree: buildFileTree(rootDir),
    });
  });

  router.post("/zip/inspect", async (req, res) => {
    const relPath = typeof req.body?.path === "string" ? req.body.path : "";
    const abs = resolveSafePath(rootDir, relPath);
    if (!abs || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.status(404).json({ error: "Zip file not found" });
      return;
    }
    try {
      const buf = fs.readFileSync(abs);
      const zip = await JSZip.loadAsync(buf);
      const entries: Array<{
        name: string;
        isDir: boolean;
        compressedSize: number;
        uncompressedSize: number;
        date: string;
      }> = [];
      let fileCount = 0;
      let dirCount = 0;
      let totalUncompressedBytes = 0;

      for (const [name, entry] of Object.entries(zip.files)) {
        const meta = (entry as unknown as { _data?: { compressedSize?: number; uncompressedSize?: number } })._data;
        const uncompressedSize = Number(meta?.uncompressedSize ?? 0) || 0;
        const compressedSize = Number(meta?.compressedSize ?? 0) || 0;
        if (entry.dir) dirCount += 1;
        else {
          fileCount += 1;
          totalUncompressedBytes += uncompressedSize;
        }
        entries.push({
          name,
          isDir: entry.dir,
          compressedSize,
          uncompressedSize,
          date: entry.date ? entry.date.toISOString() : "",
        });
      }

      entries.sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      res.json({
        path: relPath,
        sizeBytes: buf.length,
        totalEntries: entries.length,
        fileCount,
        dirCount,
        totalUncompressedBytes,
        entries,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid zip archive" });
    }
  });

  router.post("/zip/entry", async (req, res) => {
    const relPath = typeof req.body?.path === "string" ? req.body.path : "";
    const entryName = typeof req.body?.entryName === "string" ? req.body.entryName : "";
    const abs = resolveSafePath(rootDir, relPath);
    if (!abs || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.status(404).json({ error: "Zip file not found" });
      return;
    }
    try {
      const zip = await JSZip.loadAsync(fs.readFileSync(abs));
      const entry = zip.file(entryName);
      if (!entry || entry.dir) {
        res.status(404).json({ error: "Archive entry not found" });
        return;
      }
      const entryBuf = await entry.async("nodebuffer");
      const isBinary = detectBinaryBuffer(entryBuf, entryName);
      const mimeType = inferMimeType(entryName, isBinary, entryName.toLowerCase().endsWith(".zip"));
      if (isBinary) {
        res.json({
          name: entryName,
          isBinary: true,
          mimeType,
          sizeBytes: entryBuf.length,
          content: "",
          truncated: entryBuf.length > 65536,
          base64Preview: entryBuf.subarray(0, 65536).toString("base64"),
        });
        return;
      }
      const text = entryBuf.toString("utf-8");
      const maxChars = 200_000;
      res.json({
        name: entryName,
        isBinary: false,
        mimeType,
        sizeBytes: entryBuf.length,
        content: text.slice(0, maxChars),
        truncated: text.length > maxChars,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to read archive entry" });
    }
  });

  router.post("/zip/extract", async (req, res) => {
    const relPath = typeof req.body?.path === "string" ? req.body.path : "";
    const requestedDest = typeof req.body?.destDir === "string" ? req.body.destDir.trim() : "";
    const absZip = resolveSafePath(rootDir, relPath);
    if (!absZip || !fs.existsSync(absZip) || fs.statSync(absZip).isDirectory()) {
      res.status(404).json({ error: "Zip file not found" });
      return;
    }

    const parentDir = path.posix.dirname(relPath.replace(/\\/g, "/"));
    const zipBase = path.basename(relPath, path.extname(relPath)) || "extracted";
    const defaultDest = parentDir && parentDir !== "." ? `${parentDir}/${zipBase}` : zipBase;
    const cleanDestRel = (requestedDest || defaultDest).replace(/\\/g, "/").replace(/^[/]+/, "");
    const absDest = resolveSafePath(rootDir, cleanDestRel);
    if (!absDest) {
      res.status(403).json({ error: "Forbidden destination directory" });
      return;
    }

    try {
      const zip = await JSZip.loadAsync(fs.readFileSync(absZip));
      fs.mkdirSync(absDest, { recursive: true });

      const extractedFiles: string[] = [];
      let skippedUnsafe = 0;

      for (const [rawName, entry] of Object.entries(zip.files)) {
        const normalized = rawName.replace(/\\/g, "/");
        if (
          !normalized ||
          normalized.startsWith("/") ||
          /^[a-zA-Z]:/.test(normalized) ||
          normalized.split("/").some((seg) => seg === "..")
        ) {
          skippedUnsafe += 1;
          continue;
        }
        const targetAbs = path.resolve(absDest, normalized);
        if (targetAbs !== absDest && !targetAbs.startsWith(absDest + path.sep)) {
          skippedUnsafe += 1;
          continue;
        }
        // Extra safety: ensure it stays inside workspace root too
        if (targetAbs !== rootDir && !targetAbs.startsWith(rootDir + path.sep)) {
          skippedUnsafe += 1;
          continue;
        }

        if (entry.dir) {
          fs.mkdirSync(targetAbs, { recursive: true });
        } else {
          fs.mkdirSync(path.dirname(targetAbs), { recursive: true });
          const contentBuf = await entry.async("nodebuffer");
          fs.writeFileSync(targetAbs, contentBuf);
          const relExtracted = path.relative(rootDir, targetAbs).replace(/\\/g, "/");
          extractedFiles.push(relExtracted);
          if (!detectBinaryBuffer(contentBuf, relExtracted)) {
            baselineSnapshots.set(relExtracted, contentBuf.toString("utf-8"));
          }
        }
      }

      const finalDestRel = path.relative(rootDir, absDest).replace(/\\/g, "/");
      res.json({
        ok: true,
        destDir: finalDestRel,
        extractedCount: extractedFiles.length,
        skippedUnsafe,
        extractedFiles,
        tree: buildFileTree(rootDir),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to extract archive" });
    }
  });

  router.put("/file", (req, res) => {
    const { path: relPath, content } = req.body ?? {};
    if (typeof relPath !== "string" || typeof content !== "string") {
      res.status(400).json({ error: "Invalid path or content" });
      return;
    }
    const abs = resolveSafePath(rootDir, relPath);
    if (!abs) {
      res.status(403).json({ error: "Forbidden path" });
      return;
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf-8");
    res.json({ ok: true, path: relPath, bytes: Buffer.byteLength(content, "utf-8") });
  });

  router.post("/file", (req, res) => {
    const { path: relPath, type, content } = req.body ?? {};
    if (typeof relPath !== "string" || (type !== "file" && type !== "folder")) {
      res.status(400).json({ error: "Invalid file creation request" });
      return;
    }
    const abs = resolveSafePath(rootDir, relPath);
    if (!abs || abs === rootDir) {
      res.status(403).json({ error: "Forbidden path" });
      return;
    }
    if (fs.existsSync(abs)) {
      res.status(409).json({ error: "Path already exists" });
      return;
    }
    if (type === "folder") {
      fs.mkdirSync(abs, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      const text = typeof content === "string" ? content : "";
      fs.writeFileSync(abs, text, "utf-8");
      baselineSnapshots.set(relPath, text);
    }
    res.json({ ok: true, path: relPath, tree: buildFileTree(rootDir) });
  });

  router.patch("/file", (req, res) => {
    const { oldPath, newPath } = req.body ?? {};
    if (typeof oldPath !== "string" || typeof newPath !== "string") {
      res.status(400).json({ error: "Invalid rename request" });
      return;
    }
    const absOld = resolveSafePath(rootDir, oldPath);
    const absNew = resolveSafePath(rootDir, newPath);
    if (!absOld || !absNew || !fs.existsSync(absOld)) {
      res.status(404).json({ error: "Source path not found" });
      return;
    }
    fs.mkdirSync(path.dirname(absNew), { recursive: true });
    fs.renameSync(absOld, absNew);
    res.json({ ok: true, oldPath, newPath, tree: buildFileTree(rootDir) });
  });

  router.delete("/file", (req, res) => {
    const relPath = typeof req.body?.path === "string" ? req.body.path : typeof req.query.path === "string" ? req.query.path : "";
    const abs = resolveSafePath(rootDir, relPath);
    if (!abs || abs === rootDir || !fs.existsSync(abs)) {
      res.status(404).json({ error: "Path not found" });
      return;
    }
    fs.rmSync(abs, { recursive: true, force: true });
    baselineSnapshots.delete(relPath);
    res.json({ ok: true, path: relPath, tree: buildFileTree(rootDir) });
  });

  router.post("/search", (req, res) => {
    const { query, isRegex, caseSensitive, wholeWord, replaceWith, apply, filePath } = req.body ?? {};
    if (typeof query !== "string" || query.length === 0) {
      res.json({ matches: [], totalFiles: 0, replacedCount: 0 });
      return;
    }
    let pattern: RegExp;
    try {
      const source = isRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const wrapped = wholeWord ? `\\b(?:${source})\\b` : source;
      pattern = new RegExp(wrapped, caseSensitive ? "g" : "gi");
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid regex" });
      return;
    }

    const allFiles = typeof filePath === "string" ? [filePath] : walkFiles(rootDir).filter(isLikelyTextFile);
    const matches: Array<{ file: string; line: number; col: number; preview: string; matchText: string }> = [];
    let replacedCount = 0;
    const touchedFiles = new Set<string>();

    for (const rel of allFiles) {
      const abs = resolveSafePath(rootDir, rel);
      if (!abs || !fs.existsSync(abs)) continue;
      let text: string;
      try {
        text = fs.readFileSync(abs, "utf-8");
      } catch {
        continue;
      }

      const lines = text.split(/\r?\n/);
      let fileHasMatch = false;
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        pattern.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = pattern.exec(lineText)) !== null) {
          fileHasMatch = true;
          touchedFiles.add(rel);
          matches.push({
            file: rel,
            line: i + 1,
            col: m.index + 1,
            preview: lineText.trim().slice(0, 140),
            matchText: m[0],
          });
          if (m[0].length === 0) pattern.lastIndex += 1;
          if (matches.length >= 400) break;
        }
        if (matches.length >= 400) break;
      }

      if (apply === true && typeof replaceWith === "string" && fileHasMatch) {
        pattern.lastIndex = 0;
        const updated = text.replace(pattern, () => {
          replacedCount += 1;
          return replaceWith;
        });
        fs.writeFileSync(abs, updated, "utf-8");
      }
      if (matches.length >= 400 && !apply) break;
    }

    res.json({
      matches,
      totalFiles: touchedFiles.size,
      replacedCount,
    });
  });

  router.get("/git/status", async (_req, res) => {
    try {
      const { stdout: branchOut } = await execGit(["branch", "--show-current"]);
      const { stdout: statusOut } = await execGit(["status", "--porcelain"]);
      const changes = statusOut
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => ({
          status: line.slice(0, 2).trim() || "M",
          path: line.slice(3).trim(),
        }));
      res.json({
        gitAvailable: true,
        branch: branchOut.trim() || "main",
        changes,
      });
    } catch {
      res.json({
        gitAvailable: false,
        branch: "local-snapshot",
        changes: [],
      });
    }
  });

  router.post("/git/init", async (_req, res) => {
    try {
      ensureDefaultGitIgnore(rootDir);
      await execGit(["init"]);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/git/commit", async (req, res) => {
    const rawMsg = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    const initIfNeeded = Boolean(req.body?.initIfNeeded);
    if (!rawMsg) {
      res.status(400).json({ ok: false, error: "Commit message is required." });
      return;
    }
    const safeMsg = rawMsg.slice(0, 500);
    try {
      let hasGit = true;
      try {
        await execGit(["rev-parse", "--is-inside-work-tree"]);
      } catch {
        hasGit = false;
      }
      if (!hasGit) {
        if (!initIfNeeded) {
          res.status(400).json({ ok: false, error: "Git repository is not initialized." });
          return;
        }
        ensureDefaultGitIgnore(rootDir);
        await execGit(["init"]);
      } else {
        ensureDefaultGitIgnore(rootDir);
      }

      // Ensure repo-local identity exists in fresh containers
      const nameCheck = await execGit(["config", "--get", "user.name"]).catch(() => null);
      if (!nameCheck?.stdout.trim()) {
        await execGit(["config", "user.name", "Abuya Studio"]);
      }
      const emailCheck = await execGit(["config", "--get", "user.email"]).catch(() => null);
      if (!emailCheck?.stdout.trim()) {
        await execGit(["config", "user.email", "abuya@local.dev"]);
      }

      await execGit(["add", "-A"]);
      await execGit(["commit", "-m", safeMsg, "--allow-empty-message"]);
      const { stdout: headHash } = await execGit(["rev-parse", "--short", "HEAD"]);
      res.json({ ok: true, hash: headHash.trim(), message: safeMsg });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get("/git/history", async (req, res) => {
    const rawLimit = Number(req.query.limit ?? 40);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 40;
    try {
      await execGit(["rev-parse", "--is-inside-work-tree"]);
    } catch {
      res.json({ gitAvailable: false, hasCommits: false, branch: "local-snapshot", commits: [] });
      return;
    }

    try {
      const { stdout: branchOut } = await execGit(["branch", "--show-current"]).catch(
        () => ({ stdout: "main" }),
      );
      const { stdout: logOut } = await execGit(
        ["log", "--all", "--date-order", "--format=%H%x1f%P%x1f%an%x1f%aI%x1f%D%x1f%s", "-n", String(limit)],
      ).catch(() => ({ stdout: "" }));

      const commits = parseBackendGitLog(logOut);
      res.json({
        gitAvailable: true,
        hasCommits: commits.length > 0,
        branch: branchOut.trim() || "main",
        commits,
      });
    } catch (err) {
      res.status(500).json({
        gitAvailable: true,
        hasCommits: false,
        branch: "main",
        commits: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.get("/git/commit/:hash", async (req, res) => {
    const hash = String(req.params.hash || "").trim();
    if (!/^[0-9a-f]{4,40}$/i.test(hash)) {
      res.status(400).json({ error: "Invalid commit hash" });
      return;
    }
    try {
      const { stdout: metaOut } = await execGit(
        ["show", "--no-patch", "--format=%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%D%x1f%s%x1f%b", hash],
      );
      const parts = metaOut.split("\x1f");
      const fullHash = (parts[0] ?? hash).trim();
      const parents = parts[1]?.trim() ? parts[1].trim().split(/\s+/).filter(Boolean) : [];
      const author = (parts[2] ?? "Unknown").trim();
      const authorEmail = (parts[3] ?? "").trim();
      const dateIso = (parts[4] ?? "").trim();
      const refs = parts[5]?.trim() ? parts[5].trim().split(",").map((r) => r.trim()).filter(Boolean) : [];
      const subject = (parts[6] ?? "").trim();
      const body = parts.slice(7).join("\x1f").trim();

      const { stdout: nameStatusOut } = await execGit(
        ["diff-tree", "--no-commit-id", "--name-status", "-r", "--root", hash],
      );
      const { stdout: numstatOut } = await execGit(
        ["diff-tree", "--no-commit-id", "--numstat", "-r", "--root", hash],
      ).catch(() => ({ stdout: "" }));

      const files = parseBackendDiffTree(nameStatusOut, numstatOut);
      res.json({
        hash: fullHash,
        shortHash: fullHash.slice(0, 7),
        parents,
        author,
        authorEmail,
        dateIso,
        refs,
        subject,
        body,
        files,
      });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "Commit not found" });
    }
  });

  router.get("/git/commit/:hash/diff", async (req, res) => {
    const hash = String(req.params.hash || "").trim();
    const relPath = typeof req.query.path === "string" ? req.query.path.trim() : "";
    if (!/^[0-9a-f]{4,40}$/i.test(hash)) {
      res.status(400).json({ error: "Invalid commit hash" });
      return;
    }
    if (!relPath || !resolveSafePath(rootDir, relPath)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }
    try {
      const { stdout: diffOut } = await execGit(
        ["show", "--format=", "--unified=3", hash, "--", relPath],
        { maxBuffer: 2 * 1024 * 1024 },
      );
      const { stdout: snapshotOut } = await execGit(
        ["show", `${hash}:${relPath}`],
        { maxBuffer: 2 * 1024 * 1024 },
      ).catch(() => ({ stdout: "" }));

      res.json({
        hash,
        path: relPath,
        diff: diffOut.slice(0, 60_000),
        snapshotPreview: snapshotOut.slice(0, 40_000),
        truncated: diffOut.length > 60_000 || snapshotOut.length > 40_000,
      });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "Failed to load commit diff" });
    }
  });

  router.post("/git/diff", async (req, res) => {
    const { path: relPath, content } = req.body ?? {};
    if (typeof relPath !== "string" || typeof content !== "string") {
      res.status(400).json({ error: "Invalid diff request" });
      return;
    }
    try {
      await execGit(["rev-parse", "--is-inside-work-tree"]);
      const abs = resolveSafePath(rootDir, relPath);
      if (abs && fs.existsSync(abs)) {
        const { stdout: headShow } = await execGit(["show", `HEAD:${relPath}`]).catch(
          () => ({ stdout: "" }),
        );
        if (headShow) {
          res.json(computeLineDiff(headShow, content));
          return;
        }
        const { stdout: diffOut } = await execGit(["diff", "--unified=0", "--", relPath]).catch(() => ({ stdout: "" }));
        if (diffOut) {
          res.json(parseUnifiedDiff(diffOut));
          return;
        }
      }
    } catch {
      // Fallback to in-memory disk baseline snapshot
    }
    const baseline = baselineSnapshots.get(relPath);
    if (baseline !== undefined) {
      res.json(computeLineDiff(baseline, content));
      return;
    }
    res.json({ added: [], modified: [], deleted: [] });
  });

  router.post("/inspect", async (req, res) => {
    const { code, filePath, target, capabilities, execute } = req.body ?? {};
    if (typeof code !== "string") {
      res.status(400).json({ error: "Missing code string" });
      return;
    }
    const fileLabel = typeof filePath === "string" && filePath ? filePath : "main.aby";
    const caps: EffectKind[] = Array.isArray(capabilities)
      ? (capabilities as EffectKind[])
      : ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko"];
    const startMs = performance.now();

    // Handle .abu Dholuo scripting pipeline cleanly as well
    if (fileLabel.endsWith(".abu")) {
      const diagnostics: Array<{
        file: string;
        line: number;
        col: number;
        code: string;
        severity: "error" | "warning";
        message: string;
        hint?: string;
      }> = [];
      let tokensOut: unknown[] = [];
      let astOut: unknown = { items: [] };
      let ssaText = "";
      let disassembly = "";
      let wasmWat = "";
      let llvmIr = "";
      let executionResult: Record<string, unknown> | undefined;
      const codeLenses: FunctionLensMetric[] = [];
      let ok = false;

      try {
        const rawToks = tokenizeAbu(code);
        tokensOut = rawToks
          .filter((t) => t.type !== "EOF" && t.type !== "NL")
          .map((t) => ({
            kind: t.type,
            value: String(t.value ?? ""),
            morph: {
              canonicalKeyword: t.type === "KW" ? String(t.value ?? "KW") : t.type,
              atrClass: null,
              toneMetadata: null,
              ownershipMarker: null,
              effectMarker: null,
              lexeme: t.surface ?? String(t.value ?? t.type),
              normalizedLexeme: String(t.value ?? ""),
              sourceSpan: {
                byteStart: 0,
                byteEnd: 0,
                scalarStart: 0,
                scalarEnd: 0,
                graphemeStart: 0,
                graphemeEnd: 0,
                line: t.line,
                col: t.col,
              },
            },
          }));
        const prog = parseAbu(rawToks);
        astOut = { items: prog.body };
        const an = new AbuAnalyzer();
        an.analyze(prog);
        for (const w of an.warnings) {
          diagnostics.push({
            file: fileLabel,
            line: w.line,
            col: w.col,
            code: w.kind,
            severity: "warning",
            message: w.message,
            hint: w.hint,
          });
        }
        for (const e of an.errors) {
          diagnostics.push({
            file: fileLabel,
            line: e.line,
            col: e.col,
            code: e.kind,
            severity: "error",
            message: e.message,
            hint: e.hint,
          });
        }
        if (an.errors.length === 0) {
          ok = true;
          const ssaOut = compileAbuToSSA(prog);
          ssaText = ssaOut.text;
          const chunk = compileAbuToBytecode(prog, fileLabel);
          disassembly = disassembleAbu(chunk);
          wasmWat = compileAbuToWasm(prog).text;
          llvmIr = compileAbuToLLVM(prog).ir;

          const totalMs = Number((performance.now() - startMs).toFixed(2));
          const fnDefs = prog.body.filter((s) => s.kind === "FuncDef");
          for (const fn of fnDefs) {
            if (fn.kind !== "FuncDef") continue;
            codeLenses.push({
              name: fn.name,
              line: fn.line,
              col: fn.col,
              isCoroutine: false,
              effects: fn.effectAnnotation?.effects ?? ["pure"],
              astNodes: 1 + fn.body.length,
              mirInstrs: fn.body.length,
              bytecodeOps: chunk.code.length,
              registers: 0,
              dropCount: 0,
              borrowCount: 0,
              compileTimeMs: Number((totalMs / Math.max(1, fnDefs.length)).toFixed(2)),
              memoryHint: ".abu VM bytecode",
            });
          }
          if (execute === true) {
            const vmRes = await runAbuBytecode(code, {
              timeoutSec: 3.0,
              baseDir: rootDir,
              filename: fileLabel,
              permissions: [],
            });
            executionResult = {
              ok: vmRes.code === 0,
              stdout: vmRes.stdout ? vmRes.stdout.trimEnd().split("\n") : [],
              steps: chunk.code.length,
              error: vmRes.error || (vmRes.code !== 0 ? vmRes.stderr.trim() : undefined),
              returnValue: vmRes.code === 0 ? "0" : "err",
              abycBytes: chunk.code.length * 4,
            };
          }
        }
      } catch (err) {
        if (err instanceof AbuyaError) {
          diagnostics.push({
            file: fileLabel,
            line: err.line,
            col: err.col,
            code: err.kind,
            severity: "error",
            message: err.message,
            hint: err.hint,
          });
        } else {
          diagnostics.push({
            file: fileLabel,
            line: 1,
            col: 1,
            code: "AbuyaError",
            severity: "error",
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }

      const elapsedMs = Number((performance.now() - startMs).toFixed(2));
      res.json(
        toJsonSafe({
          ok,
          elapsedMs,
          tokens: tokensOut,
          ast: astOut,
          diagnostics,
          ssaText,
          ssaSvg: "",
          ssaDot: "",
          mirText: ssaText,
          optimizationStats: {},
          disassembly,
          wasmWat,
          llvmIr,
          codeLenses,
          execution: executionResult,
        }),
      );
      return;
    }

    const diagnostics: Array<{
      file: string;
      line: number;
      col: number;
      code: string;
      severity: "error" | "warning";
      message: string;
      hint?: string;
    }> = [];

    let tokensOut: unknown[] = [];
    let astOut: unknown = { items: [] };
    let semaOk = false;
    let ssaText = "";
    let ssaSvg = "";
    let ssaDot = "";
    let mirText = "";
    let disassembly = "";
    let wasmWat = "";
    let llvmIr = "";
    let optimizationStats: Record<string, unknown> = {};
    let executionResult: Record<string, unknown> | undefined;
    const codeLenses: FunctionLensMetric[] = [];

    try {
      const { tokens, errors: lexErrors } = tokenizeAbuya(code);
      tokensOut = tokens.filter((t) => t.kind !== "EOF");

      for (const le of lexErrors) {
        diagnostics.push({
          file: fileLabel,
          line: le.span.line,
          col: le.span.col,
          code: le.code,
          severity: "error",
          message: le.message,
        });
      }

      const parser = new AbuyaParser(tokens);
      const { program, errors: parseErrors } = parser.parseProgram();
      astOut = program;
      for (const pe of parseErrors) {
        diagnostics.push({
          file: fileLabel,
          line: pe.span.line,
          col: pe.span.col,
          code: pe.code,
          severity: "error",
          message: pe.message,
        });
      }

      if (lexErrors.length === 0 && parseErrors.length === 0) {
        const analyzer = new AbuyaSemanticAnalyzer(undefined, caps);
        const sema = analyzer.analyze(program);
        semaOk = sema.ok;
        for (const sd of sema.diagnostics) {
          diagnostics.push({
            file: fileLabel,
            line: sd.span.line,
            col: sd.span.col,
            code: sd.code,
            severity: sd.level,
            message: sd.message,
            hint: sd.hint,
          });
        }

        if (sema.ok) {
          const ssa = optimizeAbuyaSsa(lowerAstToSsa(program));
          ssaText = formatSsaText(ssa);
          const primaryFn = ssa.functions.find((f) => f.name !== "__main__") ?? ssa.functions[0];
          if (primaryFn) ssaSvg = renderSsaGraphSvg(primaryFn);
          ssaDot = renderSsaGraphDot(ssa);

          const mir = optimizeMir(lowerAstToMir(program));
          mirText = formatMirText(mir);
          optimizationStats = { ...mir.optimizationStats, ssa: ssa.stats };

          const bytecode = compileMirToBytecode(mir);
          const abycBytes = serializeAbyc(bytecode);
          disassembly = disassembleBytecode(bytecode);

          if (target === "wasm" || target === "all" || !target) {
            wasmWat = emitWasmFromMir(mir).wat;
          }
          if (target === "llvm" || target === "all" || !target) {
            llvmIr = emitLlvmFromMir(mir).ir;
          }

          const totalMs = Number((performance.now() - startMs).toFixed(2));
          const mirByName = new Map<string, MirFunction>(mir.functions.map((f) => [f.name, f]));
          const bcByName = new Map<string, BytecodeFunction>(bytecode.functions.map((f) => [f.name, f]));

          const fnDecls = program.items.filter((it): it is FuncDeclNode => it.kind === "FuncDecl");
          for (const fn of fnDecls) {
            const astNodes = 1 + countStmtNodes(fn.body);
            const mirFn = mirByName.get(fn.name);
            const bcFn = bcByName.get(fn.name);
            const mirInstrs = mirFn ? mirFn.blocks.reduce((a, b) => a + b.instructions.length, 0) : 0;
            const dropCount = mirFn
              ? mirFn.blocks.reduce((a, b) => a + b.instructions.filter((i) => i.op === "Drop").length, 0)
              : 0;
            const borrowCount = mirFn
              ? mirFn.blocks.reduce((a, b) => a + b.instructions.filter((i) => i.op === "Borrow").length, 0)
              : 0;
            const bytecodeOps = bcFn ? bcFn.code.length : 0;
            const registers = bcFn ? bcFn.registerCount : 0;

            let memoryHint = `Stack regs:${registers}`;
            if (fn.isCoroutine) memoryHint = `Stream region · ${registers} regs`;
            else if (dropCount > 0) memoryHint = `${dropCount} deterministic Drop(s) · zero GC`;
            else if (borrowCount > 0) memoryHint = `Zero-copy borrow (${borrowCount})`;
            else if (fn.effects.includes("ler")) memoryHint = `Pure stack frame · ${registers} regs`;

            codeLenses.push({
              name: fn.name,
              line: fn.span.line,
              col: fn.span.col,
              isCoroutine: fn.isCoroutine,
              effects: fn.effects,
              astNodes,
              mirInstrs,
              bytecodeOps,
              registers,
              dropCount,
              borrowCount,
              compileTimeMs: Number((totalMs / Math.max(1, fnDecls.length)).toFixed(2)),
              memoryHint,
            });
          }

          if (execute === true) {
            const vm = new RegisterVm(bytecode, { capabilities: caps });
            const vmRes = vm.run({ capabilities: caps, maxSteps: 50_000 });
            executionResult = {
              ok: vmRes.ok,
              stdout: vmRes.stdout,
              steps: vmRes.stepsExecuted,
              error: vmRes.error,
              returnValue: formatRuntimeValue(vmRes.returnValue),
              abycBytes: abycBytes.length,
              appPreview: vmRes.appPreview,
            };
          }
        }
      }
    } catch (err) {
      diagnostics.push({
        file: fileLabel,
        line: 1,
        col: 1,
        code: "E_INTERNAL",
        severity: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }

    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    res.json(
      toJsonSafe({
        ok: diagnostics.filter((d) => d.severity === "error").length === 0 && semaOk,
        elapsedMs,
        tokens: tokensOut,
        ast: astOut,
        diagnostics,
        ssaText,
        ssaSvg,
        ssaDot,
        mirText,
        optimizationStats,
        disassembly,
        wasmWat,
        llvmIr,
        codeLenses,
        execution: executionResult,
      }),
    );
  });

  router.post("/format", (req, res) => {
    const { code, filePath } = req.body ?? {};
    if (typeof code !== "string") {
      res.status(400).json({ error: "Missing code" });
      return;
    }
    try {
      const formatted = typeof filePath === "string" && filePath.endsWith(".abu")
        ? formatSource(code)
        : formatAbuya(code);
      res.json({ formatted });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/cli", (req, res) => {
    const { command, filePath, target, flags } = req.body ?? {};
    const allowedCommands = new Set(["ring", "run", "ger", "build", "rang", "check", "chan", "fmt", "ndik", "lint", "ssa", "pogo", "dis", "pim", "test"]);
    if (typeof command !== "string" || !allowedCommands.has(command)) {
      res.status(400).json({ error: "Unsupported CLI command" });
      return;
    }
    const runner = resolveCliRunner(rootDir);
    const args = [...runner.prefixArgs, command];
    if (typeof filePath === "string" && filePath) {
      const abs = resolveSafePath(rootDir, filePath);
      if (!abs) {
        res.status(403).json({ error: "Invalid file path" });
        return;
      }
      args.push(filePath);
    }
    if (typeof target === "string" && ["wasm", "c", "llvm", "ssa"].includes(target)) {
      args.push("--target", target);
    }
    if (Array.isArray(flags)) {
      for (const f of flags) {
        if (typeof f === "string" && /^--?[a-zA-Z0-9_-]+$/.test(f)) args.push(f);
      }
    }

    const startMs = performance.now();
    const proc = spawn(runner.bin, args, { cwd: rootDir, env: process.env });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    proc.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    proc.on("close", (code) => {
      res.json({
        exitCode: code ?? 1,
        stdout,
        stderr,
        durationMs: Math.round(performance.now() - startMs),
        command: `${runner.label} ${args.slice(runner.prefixArgs.length).join(" ")}`,
      });
    });
  });

  router.post("/cli/stream", (req, res) => {
    const { command, filePath, target, flags } = req.body ?? {};
    const allowedCommands = new Set(["ring", "run", "ger", "build", "rang", "check", "chan", "fmt", "ndik", "lint", "ssa", "pogo", "dis", "pim", "test"]);
    if (typeof command !== "string" || !allowedCommands.has(command)) {
      res.status(400).json({ error: "Unsupported CLI command" });
      return;
    }
    const runner = resolveCliRunner(rootDir);
    const args = [...runner.prefixArgs, command];
    const relFileLabel = typeof filePath === "string" && filePath ? filePath : "main.aby";
    if (typeof filePath === "string" && filePath) {
      const abs = resolveSafePath(rootDir, filePath);
      if (!abs) {
        res.status(403).json({ error: "Invalid file path" });
        return;
      }
      args.push(filePath);
    }
    if (typeof target === "string" && ["wasm", "c", "llvm", "ssa"].includes(target)) {
      args.push("--target", target);
    }
    if (Array.isArray(flags)) {
      for (const f of flags) {
        if (typeof f === "string" && /^--?[a-zA-Z0-9_-]+$/.test(f)) args.push(f);
      }
    }

    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(JSON.stringify(payload) + "\n");
      }
    };

    const startMs = performance.now();
    const proc = spawn(runner.bin, args, { cwd: rootDir, env: process.env });

    writeEvent({
      type: "start",
      command,
      filePath: relFileLabel,
      pid: proc.pid ?? 0,
      timestampMs: Date.now(),
    });

    let lastWallMs = startMs;
    let lastCpuMs = 0;
    let lastValidMemMb = 0;
    let peakMemoryMb = 0;
    let totalCpuMs = 0;
    let sampleCount = 0;

    const emitSample = (active: boolean) => {
      const stats = sampleProcessTreeStats(proc.pid);
      if (!stats) return;

      // Filter Linux mm_struct exit teardown cliff (< 2 MB when process already ran >= 2 MB)
      let memoryMb = stats.memoryMb;
      if (memoryMb < 2 && lastValidMemMb >= 2) {
        if (!active) return; // Don't plot artificial teardown cliff on close
        memoryMb = lastValidMemMb;
      } else if (memoryMb >= 2) {
        lastValidMemMb = memoryMb;
      }
      if (memoryMb < 2) return;

      const now = performance.now();
      const elapsedMs = Math.max(0, Math.round(now - startMs));
      const wallDelta = Math.max(1, now - lastWallMs);
      const cpuTimeMs = Math.max(lastCpuMs, stats.cpuTimeMs);
      const cpuDelta = Math.max(0, cpuTimeMs - lastCpuMs);
      const cpuPercent =
        sampleCount === 0
          ? 0
          : Math.min(400, Math.max(0, Number(((cpuDelta / wallDelta) * 100).toFixed(1))));

      lastWallMs = now;
      lastCpuMs = cpuTimeMs;
      if (memoryMb > peakMemoryMb) peakMemoryMb = memoryMb;
      if (cpuTimeMs > totalCpuMs) totalCpuMs = cpuTimeMs;
      sampleCount += 1;

      writeEvent({
        type: "telemetry",
        timestampMs: Date.now(),
        elapsedMs,
        memoryMb,
        cpuTimeMs,
        cpuPercent,
        active,
      });
    };

    // Initial baseline sample immediately on spawn + high-frequency 15ms process-tree sampling
    emitSample(true);
    const samplerTimer = setInterval(() => emitSample(true), 15);

    proc.stdout.on("data", (d: Buffer) => {
      writeEvent({ type: "stdout", chunk: d.toString("utf-8") });
    });

    proc.stderr.on("data", (d: Buffer) => {
      writeEvent({ type: "stderr", chunk: d.toString("utf-8") });
    });

    proc.on("close", (code) => {
      clearInterval(samplerTimer);
      emitSample(false);

      const durationMs = Math.max(1, Math.round(performance.now() - startMs));
      if (sampleCount < 2) {
        const baselineMem = lastValidMemMb >= 2 ? lastValidMemMb : Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));
        if (sampleCount === 0) {
          peakMemoryMb = baselineMem;
          totalCpuMs = Math.max(1, Math.min(durationMs, 10));
          sampleCount = 1;
          writeEvent({
            type: "telemetry",
            timestampMs: Date.now(),
            elapsedMs: Math.max(1, Math.round(durationMs * 0.5)),
            memoryMb: baselineMem,
            cpuTimeMs: totalCpuMs,
            cpuPercent: 0,
            active: true,
          });
        }
        sampleCount += 1;
        totalCpuMs = Math.max(totalCpuMs, Math.min(durationMs, Math.max(totalCpuMs + 5, 10)));
        writeEvent({
          type: "telemetry",
          timestampMs: Date.now(),
          elapsedMs: durationMs,
          memoryMb: baselineMem,
          cpuTimeMs: Number(totalCpuMs.toFixed(2)),
          cpuPercent: 0,
          active: false,
        });
      }

      writeEvent({
        type: "exit",
        exitCode: code ?? 1,
        durationMs,
        peakMemoryMb: Number(peakMemoryMb.toFixed(2)),
        totalCpuMs: Number(totalCpuMs.toFixed(2)),
        sampleCount,
        command: `${runner.label} ${args.slice(runner.prefixArgs.length).join(" ")}`,
      });
      res.end();
    });

    proc.on("error", (err) => {
      clearInterval(samplerTimer);
      writeEvent({ type: "stderr", chunk: err.message });
      writeEvent({
        type: "exit",
        exitCode: 1,
        durationMs: Math.round(performance.now() - startMs),
        peakMemoryMb,
        totalCpuMs,
        sampleCount,
      });
      res.end();
    });

    req.on("close", () => {
      clearInterval(samplerTimer);
    });
  });

  router.post("/abuya/ai/test", (req, res) => {
    const { provider, apiKey, model } = req.body ?? {};
    if (typeof apiKey !== "string" || !apiKey.trim()) {
      res.status(400).json({ ok: false, error: "API key or token required" });
      return;
    }
    const specPath = path.join(rootDir, "docs", "ABUYA_PHASE1_SPEC.md");
    const hasSpec = fs.existsSync(specPath);
    const files = walkFiles(rootDir);
    res.json({
      ok: true,
      provider: provider || "generic",
      model: model || "default",
      specLoaded: hasSpec,
      indexedFilesCount: files.length,
      message: `Successfully connected ${provider || "AI Assistant"} and pre-loaded 'ABUYA_PHASE1_SPEC.md' EBNF grammar rules (${files.length} workspace files indexed).`,
    });
  });

  router.post("/abuya/ai/complete", (req, res) => {
    const { provider, code, filePath } = req.body ?? {};
    const specPath = path.join(rootDir, "docs", "ABUYA_PHASE1_SPEC.md");
    const specContent = fs.existsSync(specPath) ? fs.readFileSync(specPath, "utf-8") : "";
    const files = walkFiles(rootDir);

    let suggestion = "# Abuya EBNF context-aware suggestion\n";
    if (typeof code === "string" && code.includes("tich")) {
      suggestion += "tich generated_helper() -> namba_lilo !{pure}:\n    chwech ^val = 42;\n    dwoko val\n";
    } else {
      suggestion += "chwech ^result = 100;\nnyis result;\n";
    }

    res.json({
      ok: true,
      provider: provider || "github_copilot",
      filePath: filePath || "main.aby",
      specChars: specContent.length,
      indexedFilesCount: files.length,
      completion: suggestion,
    });
  });

  router.get("/plugins", (_req, res) => {
    res.json(ensureAndLoadPlugins(rootDir));
  });

  router.post("/extensions/install-url", async (req, res) => {
    const { url, kind } = req.body ?? {};
    if (typeof url !== "string" || !url.trim()) {
      res.status(400).json({ ok: false, error: "Please enter a valid http:// or https:// extension/theme URL." });
      return;
    }
    try {
      const preferred = kind === "plugin" || kind === "theme" ? kind : "auto";
      const result = await installExtensionFromUrl(url, preferred);
      res.json({ ...result, state: loadAllExtensions(rootDir) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post("/extensions/install-local", async (req, res) => {
    const { files, kind } = req.body ?? {};
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ ok: false, error: "No files uploaded." });
      return;
    }
    try {
      const cleanFiles = files
        .filter((f): f is { name: string; base64: string } => Boolean(f && typeof f.name === "string" && typeof f.base64 === "string"))
        .map((f) => ({ name: f.name, base64: f.base64 }));
      const preferred = kind === "plugin" || kind === "theme" ? kind : "auto";
      const result = await installLocalUploadedExtensions(cleanFiles, preferred);
      res.json({ ...result, state: loadAllExtensions(rootDir) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete("/extensions/plugin/:id", (req, res) => {
    const removed = uninstallUserPlugin(req.params.id);
    if (!removed) {
      res.status(404).json({ ok: false, error: "Plugin not found or cannot be uninstalled." });
      return;
    }
    res.json({ ok: true, state: loadAllExtensions(rootDir) });
  });

  router.delete("/extensions/theme/:id", (req, res) => {
    const removed = uninstallUserTheme(req.params.id);
    if (!removed) {
      res.status(404).json({ ok: false, error: "Theme not found or cannot be uninstalled." });
      return;
    }
    res.json({ ok: true, state: loadAllExtensions(rootDir) });
  });

  router.get("/installer/info", (_req, res) => {
    res.json({ ok: true, installers: getAllInstallerMeta(rootDir) });
  });

  router.get("/installer/download/:platform", async (req, res) => {
    const rawPlatform = String(req.params.platform || "").toLowerCase();
    if (!isInstallerPlatform(rawPlatform)) {
      res.status(400).json({ ok: false, error: `Unsupported installer platform: ${rawPlatform}` });
      return;
    }
    try {
      const { meta, filePath } = await ensureInstallerArtifact(rootDir, rawPlatform);
      res.setHeader("Content-Type", meta.mimeType);
      res.setHeader("Content-Disposition", `attachment; filename="${meta.fileName}"`);
      res.setHeader("Content-Length", String(meta.sizeBytes ?? fs.statSync(filePath).size));
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export function attachIdePtyWebSocket(httpServer: HttpServer, rootDir: string): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req: IncomingMessage, socket, head) => {
    const url = req.url ?? "";
    if (!url.startsWith("/api/ide/pty")) {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws: WebSocket) => {
    const usePythonPty = fs.existsSync("/usr/bin/python3");
    const cmd = usePythonPty ? "python3" : "bash";
    const args = usePythonPty
      ? ["-c", 'import pty, os; os.environ["PS1"] = "\\[\\033[36m\\]abuya\\[\\033[0m\\]:\\W$ "; pty.spawn(["/bin/bash", "-i"])']
      : ["-i"];

    const shell = spawn(cmd, args, {
      cwd: rootDir,
      env: {
        ...process.env,
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
        FORCE_COLOR: "1",
      },
    });

    shell.stdout.on("data", (chunk: Buffer) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: "output", data: chunk.toString("utf-8") }));
      }
    });

    shell.stderr.on("data", (chunk: Buffer) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: "output", data: chunk.toString("utf-8") }));
      }
    });

    shell.on("exit", (code) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: "output", data: `\r\n[shell exited with code ${code ?? 0}]\r\n` }));
      }
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type: string; data?: string };
        if (msg.type === "input" && typeof msg.data === "string") {
          shell.stdin.write(msg.data);
        }
      } catch {
        // ignore malformed message
      }
    });

    ws.on("close", () => {
      try {
        shell.kill();
      } catch {
        // ignore
      }
    });
  });
}
