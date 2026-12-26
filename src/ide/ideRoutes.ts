import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import express from "express";
import JSZip from "jszip";
import { WebSocketServer } from "ws";
import { debugSource } from "../abuya/debugger.js";
import { formatSource as formatLegacyAbuya } from "../abuya/formatter.js";
import { visualizeAbuyaAst } from "../abuya/lang/ast_visualizer.js";
import { formatAbuya } from "../abuya/lang/formatter.js";
import { AbuyaLspServer } from "../abuya/lang/lsp.js";
import { compileAndRunAbuya, type RuntimeTraceReport } from "../abuya/lang/pkg.js";
import type { AllocationRecord } from "../abuya/lang/runtime.js";
import type { RuntimeScopeFrame, RuntimeVariableEntry, VmStepSnapshot } from "../abuya/lang/vm.js";
import { runBootstrapPipeline } from "../abuya/bootstrap.js";
import { runTestSuite } from "../abuya/testing.js";
import { startProcessMonitor } from "./processMonitor.js";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-electron",
  "target",
  ".aistudio",
  ".playwright-cli",
  "release",
]);

interface FileEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  size?: number;
  children?: FileEntry[];
}

export interface GitStatusFile {
  path: string;
  status: string;
  staged: boolean;
}

export interface GitCommitSummary {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  date: string;
  message: string;
  refs: string;
}

async function adaptLegacyDebugToTrace(sourceText: string): Promise<RuntimeTraceReport | null> {
  const dbg = await debugSource(sourceText, { maxSteps: 500 });
  if (!dbg.steps || dbg.steps.length === 0) return null;

  let peakBytes = 0;
  let handleSeq = 0;
  const liveHandleByKey = new Map<string, AllocationRecord>();
  const allAllocHistory: AllocationRecord[] = [];
  const dropEvents: Array<{ bindingName: string; handleId: number; step: number }> = [];
  let totalDropped = 0;

  const snapshots: VmStepSnapshot[] = dbg.steps.map((frame) => {
    const step = frame.step;
    const activeKeysThisStep = new Set<string>();

    const scopes: RuntimeScopeFrame[] = frame.scopes.map((sc, depthIdx) => {
      const fnName = sc.name === "<global>" ? "__main__" : sc.name;
      const variables: RuntimeVariableEntry[] = sc.vars.map((v, varIdx) => {
        const key = `${depthIdx}:${v.name}`;
        activeKeysThisStep.add(key);
        const bytes = 16 + v.value.length;
        let rec = liveHandleByKey.get(key);
        if (!rec || rec.valuePreview !== v.value) {
          if (rec && !rec.dropped) {
            rec.dropped = true;
            rec.droppedAtStep = step;
            totalDropped += 1;
            dropEvents.push({ bindingName: rec.bindingName, handleId: rec.handleId, step });
          }
          rec = {
            handleId: ++handleSeq,
            bindingName: v.name,
            fnName,
            valueKind: v.type,
            valuePreview: v.value,
            sizeBytes: bytes,
            scopeDepth: depthIdx,
            dropped: false,
            allocatedAtStep: step,
          };
          liveHandleByKey.set(key, rec);
          allAllocHistory.push(rec);
        }
        return {
          name: v.name,
          register: `r${varIdx}`,
          kind: v.type,
          value: v.value,
          ownership: v.isConst ? "value" : "owned",
          bytes,
          handleId: rec.handleId,
          scopeDepth: depthIdx,
          isParam: false,
        };
      });

      return {
        frameId: `${fnName}@${depthIdx}`,
        fnName,
        depth: depthIdx,
        line: frame.line,
        ip: step,
        entryStep: 1,
        effects: ["ler", "lok", "nyis"],
        variables,
      };
    });

    for (const [key, rec] of liveHandleByKey.entries()) {
      if (!activeKeysThisStep.has(key) && !rec.dropped) {
        rec.dropped = true;
        rec.droppedAtStep = step;
        totalDropped += 1;
        dropEvents.push({ bindingName: rec.bindingName, handleId: rec.handleId, step });
        liveHandleByKey.delete(key);
      }
    }

    let liveBytes = 0;
    let liveHandles = 0;
    for (const rec of liveHandleByKey.values()) {
      if (!rec.dropped) {
        liveHandles += 1;
        liveBytes += rec.sizeBytes;
      }
    }
    if (liveBytes > peakBytes) peakBytes = liveBytes;

    const regs: Record<string, string> = {};
    for (const sf of scopes) {
      for (const v of sf.variables) {
        regs[v.name] = v.value;
      }
    }

    return {
      step,
      fnName: scopes[scopes.length - 1]?.fnName ?? "__main__",
      ip: step - 1,
      line: frame.line,
      op: { op: "CALL", dst: 0, callee: frame.stmtLabel, args: [] },
      registers: regs,
      temps: {},
      scopes,
      allocations: allAllocHistory.slice(-200).map((a) => ({ ...a })),
      memory: {
        totalAllocated: handleSeq,
        totalDropped,
        liveHandles,
        liveBytes,
        peakBytes,
        doubleDropsPrevented: 0,
        dropEvents: dropEvents.slice(-50),
      },
      stdout: frame.stdout ? frame.stdout.split("\n") : [],
      liveHandles,
      liveBytes,
    };
  });

  return {
    mode: "interpreter",
    snapshots,
    profile: {
      totalSteps: snapshots.length,
      instructionsByOpcode: { STEP: snapshots.length },
      stepsByFunction: { __main__: snapshots.length },
      callCounts: {},
      dropCount: totalDropped,
      peakLiveBytes: peakBytes,
      snapshotsCaptured: snapshots.length,
    },
    truncated: dbg.truncated,
  };
}

function listWorkspaceTree(rootDir: string, dirPath: string, depth = 0): FileEntry[] {
  if (depth > 4 || !fs.existsSync(dirPath)) return [];
  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((d) => !IGNORED_DIRS.has(d.name) && (!d.name.startsWith(".") || d.name === ".github"))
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
    let size = 0;
    try {
      size = fs.statSync(abs).size;
    } catch {
      size = 0;
    }
    return { name: ent.name, path: rel, type: "file", size };
  });
}

function resolveSafePath(rootDir: string, relPath: string): string | null {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const resolved = path.resolve(rootDir, normalized);
  const absRoot = path.resolve(rootDir);
  if (resolved !== absRoot && !resolved.startsWith(absRoot + path.sep)) return null;
  return resolved;
}

function walkWorkspaceFiles(rootDir: string, dirPath: string, out: string[] = []): string[] {
  if (!fs.existsSync(dirPath)) return out;
  for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(ent.name) || ent.name.startsWith(".")) continue;
    const abs = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      walkWorkspaceFiles(rootDir, abs, out);
    } else if (ent.isFile()) {
      out.push(abs);
    }
  }
  return out;
}

function runGit(rootDir: string, args: string[], timeoutMs = 8000): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync("git", ["-c", `safe.directory=${path.resolve(rootDir)}`, ...args], {
      cwd: rootDir,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return { ok: true, stdout, stderr: "" };
  } catch (err) {
    const e = err as { stdout?: string | Buffer; stderr?: string | Buffer; message?: string };
    return {
      ok: false,
      stdout: e.stdout ? String(e.stdout) : "",
      stderr: e.stderr ? String(e.stderr) : (e.message ?? "Git command failed"),
    };
  }
}

function hasGitRepo(rootDir: string): boolean {
  return fs.existsSync(path.join(rootDir, ".git"));
}

export function getGitRemoteUrl(rootDir: string, remoteName = "origin"): string {
  if (!hasGitRepo(rootDir)) return "";
  const remList = runGit(rootDir, ["remote"]);
  if (!remList.ok) return "";
  const remotes = remList.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!remotes.includes(remoteName)) {
    return "";
  }
  const rem = runGit(rootDir, ["remote", "get-url", remoteName]);
  return rem.ok ? rem.stdout.trim() : "";
}

function scrubPatFromText(text: string, pat?: string): string {
  if (!pat || !pat.trim()) return text;
  return text.split(pat.trim()).join("***");
}

function runGitAsync(
  rootDir: string,
  args: string[],
  timeoutMs = 20000,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["-c", `safe.directory=${path.resolve(rootDir)}`, ...args],
      {
        cwd: rootDir,
        encoding: "utf8",
        timeout: timeoutMs,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            stdout: stdout || "",
            stderr: stderr || err.message,
          });
        } else {
          resolve({ ok: true, stdout: stdout || "", stderr: stderr || "" });
        }
      },
    );
  });
}

export function createIdeRouter(rootDir: string): express.Router {
  const router = express.Router();
  const lspServer = new AbuyaLspServer();
  const extDir = path.join(rootDir, ".abuya-ide", "extensions");

  // --------------------------------------------------------------------------
  // Workspace & File Management
  // --------------------------------------------------------------------------
  router.get("/workspace", (_req, res) => {
    const gitInitialized = hasGitRepo(rootDir);
    let branch = "";
    let remoteUrl = "";
    if (gitInitialized) {
      const br = runGit(rootDir, ["rev-parse", "--abbrev-ref", "HEAD"]);
      if (br.ok) branch = br.stdout.trim();
      remoteUrl = getGitRemoteUrl(rootDir, "origin");
    }
    res.status(200).json({
      rootName: path.basename(rootDir),
      gitInitialized,
      branch,
      remoteUrl,
      targets: ["bytecode", "wasm", "llvm", "c"],
      tree: listWorkspaceTree(rootDir, rootDir),
    });
  });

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

  const saveFileHandler = (req: express.Request, res: express.Response) => {
    const { path: rel, content, isDir } = req.body ?? {};
    if (typeof rel !== "string") {
      res.status(400).json({ error: "Invalid path" });
      return;
    }
    const abs = resolveSafePath(rootDir, rel);
    if (!abs) {
      res.status(403).json({ error: "Forbidden path" });
      return;
    }
    if (isDir === true) {
      fs.mkdirSync(abs, { recursive: true });
      res.status(200).json({ ok: true, path: rel });
      return;
    }
    if (typeof content !== "string") {
      res.status(400).json({ error: "Invalid content" });
      return;
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
    res.status(200).json({ ok: true, path: rel });
  };

  router.post("/file", saveFileHandler);
  router.put("/file", saveFileHandler);

  router.patch("/file", (req, res) => {
    const { oldPath, newPath } = req.body ?? {};
    if (typeof oldPath !== "string" || typeof newPath !== "string") {
      res.status(400).json({ error: "oldPath and newPath required" });
      return;
    }
    const absOld = resolveSafePath(rootDir, oldPath);
    const absNew = resolveSafePath(rootDir, newPath);
    if (!absOld || !absNew || !fs.existsSync(absOld)) {
      res.status(404).json({ error: "Source file not found" });
      return;
    }
    fs.mkdirSync(path.dirname(absNew), { recursive: true });
    fs.renameSync(absOld, absNew);
    res.status(200).json({ ok: true, oldPath, newPath });
  });

  router.delete("/file", (req, res) => {
    const rel =
      typeof req.query.path === "string"
        ? req.query.path
        : typeof req.body?.path === "string"
          ? req.body.path
          : "";
    const abs = resolveSafePath(rootDir, rel);
    if (!abs || abs === path.resolve(rootDir) || !fs.existsSync(abs)) {
      res.status(404).json({ error: "Target not found" });
      return;
    }
    fs.rmSync(abs, { recursive: true, force: true });
    res.status(200).json({ ok: true, path: rel });
  });

  router.post("/upload", async (req, res) => {
    const files = Array.isArray(req.body?.files) ? req.body.files : [];
    const saved: string[] = [];
    for (const f of files) {
      if (!f || typeof f.path !== "string" || typeof f.content !== "string") continue;
      const abs = resolveSafePath(rootDir, f.path);
      if (!abs) continue;
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, f.content, "utf8");
      saved.push(f.path);
    }
    res.status(200).json({ ok: true, savedCount: saved.length, saved });
  });

  router.get("/zip/export", async (_req, res) => {
    const zip = new JSZip();
    const files = walkWorkspaceFiles(rootDir, rootDir);
    for (const abs of files) {
      const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
      try {
        const buf = fs.readFileSync(abs);
        zip.file(rel, buf);
      } catch {
        // skip unreadable file
      }
    }
    const outBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    res.setHeader("Content-Disposition", 'attachment; filename="abuya-workspace.zip"');
    res.status(200).type("application/zip").send(outBuf);
  });

  router.post("/cloud-compile", async (req, res) => {
    const { filePath, code, targets } = req.body ?? {};
    const entryPath = typeof filePath === "string" && filePath.trim() ? filePath.trim() : "examples/abuya_independent.aby";
    const src = typeof code === "string" && code.trim() ? code : (fs.existsSync(path.join(rootDir, entryPath)) ? fs.readFileSync(path.join(rootDir, entryPath), "utf-8") : "");
    const tgts = Array.isArray(targets) && targets.length > 0 ? targets : ["vm", "wasm", "llvm"];

    try {
      const { compileAndRunAbuya } = await import("../abuya/lang/pkg.js");
      const result = compileAndRunAbuya(src, {
        target: "all",
        trace: true,
        maxSteps: 15_000,
      });

      res.status(200).json({
        ok: result.ok,
        cloudRunner: "GitHub Actions / Abuya Cloud Service v1.0",
        entryPath,
        timestamp: new Date().toISOString(),
        targets: tgts,
        execution: result.execution ?? null,
        bytecodeBytes: result.abycBytes?.length ?? 0,
        wasmEmitted: Boolean(result.wasm),
        llvmEmitted: Boolean(result.llvm),
        diagnostics: [...result.lexErrors, ...result.parseErrors, ...result.semanticDiagnostics],
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.post("/search", (req, res) => {
    const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
    const useRegex = req.body?.regex === true;
    const matchCase = req.body?.matchCase === true;
    if (!query) {
      res.status(200).json({ results: [] });
      return;
    }
    let rx: RegExp | null = null;
    if (useRegex) {
      try {
        rx = new RegExp(query, matchCase ? "g" : "gi");
      } catch {
        res.status(400).json({ error: "Invalid regular expression" });
        return;
      }
    }

    const hits: Array<{ path: string; line: number; col: number; snippet: string }> = [];
    const files = walkWorkspaceFiles(rootDir, rootDir);
    const needleCmp = matchCase ? query : query.toLowerCase();

    for (const abs of files) {
      if (hits.length >= 250) break;
      const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
      if (!/\.(aby|abu|ts|tsx|js|json|md|toml|c|h)$/i.test(rel)) continue;
      try {
        const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          let col = -1;
          if (rx) {
            rx.lastIndex = 0;
            const m = rx.exec(line);
            if (m) col = m.index + 1;
          } else {
            const hay = matchCase ? line : line.toLowerCase();
            const idx = hay.indexOf(needleCmp);
            if (idx >= 0) col = idx + 1;
          }
          if (col > 0) {
            hits.push({
              path: rel,
              line: i + 1,
              col,
              snippet: line.trim().slice(0, 140),
            });
            if (hits.length >= 250) break;
          }
        }
      } catch {
        // skip
      }
    }
    res.status(200).json({ results: hits });
  });

  router.post("/replace", (req, res) => {
    const query = typeof req.body?.query === "string" ? req.body.query : "";
    const replaceWith = typeof req.body?.replaceWith === "string" ? req.body.replaceWith : "";
    const targetPath = typeof req.body?.path === "string" ? req.body.path : "";
    const useRegex = req.body?.regex === true;
    const matchCase = req.body?.matchCase === true;
    if (!query) {
      res.status(400).json({ error: "Missing search query" });
      return;
    }

    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    let rx: RegExp;
    try {
      rx = new RegExp(useRegex ? query : escaped, matchCase ? "g" : "gi");
    } catch {
      res.status(400).json({ error: "Invalid regular expression" });
      return;
    }

    const candidateFiles: string[] = [];
    if (targetPath) {
      const abs = resolveSafePath(rootDir, targetPath);
      if (!abs || !fs.existsSync(abs)) {
        res.status(404).json({ error: "Target file not found" });
        return;
      }
      candidateFiles.push(abs);
    } else {
      for (const abs of walkWorkspaceFiles(rootDir, rootDir)) {
        const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
        if (/\.(aby|abu|ts|tsx|js|json|md|toml|c|h)$/i.test(rel)) {
          candidateFiles.push(abs);
        }
      }
    }

    let filesModified = 0;
    let replacements = 0;
    const modifiedPaths: string[] = [];
    for (const abs of candidateFiles) {
      try {
        const raw = fs.readFileSync(abs, "utf8");
        let countInFile = 0;
        const next = raw.replace(rx, (...args) => {
          countInFile++;
          if (useRegex) {
            const matchStr = args[0] as string;
            return matchStr.replace(rx, replaceWith);
          }
          return replaceWith;
        });
        if (countInFile > 0 && next !== raw) {
          fs.writeFileSync(abs, next, "utf8");
          filesModified++;
          replacements += countInFile;
          modifiedPaths.push(path.relative(rootDir, abs).replace(/\\/g, "/"));
        }
      } catch {
        // skip
      }
    }

    res.status(200).json({ ok: true, filesModified, replacements, modifiedPaths });
  });

  // --------------------------------------------------------------------------
  // Inspect, Format, LSP
  // --------------------------------------------------------------------------
  router.post("/inspect", async (req, res) => {
    const { code, mode, title } = req.body ?? {};
    if (typeof code !== "string") {
      res.status(400).json({ error: "Missing code string" });
      return;
    }
    const ast = visualizeAbuyaAst(code, {
      mode: mode === "aby" || mode === "abu" ? mode : "auto",
      title: typeof title === "string" ? title : "ABUYA Abstract Syntax Tree",
    });
    const pipeline = compileAndRunAbuya(code, {
      target: "all",
      trace: true,
      maxSteps: 10_000,
      maxSnapshots: 500,
    });
    let runtimeTrace = pipeline.runtimeTrace ?? null;
    if (!runtimeTrace && ast.mode === "abu") {
      runtimeTrace = await adaptLegacyDebugToTrace(code);
    }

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
            runtimeTrace,
            diagnostics:
              ast.mode === "abu" && !pipeline.ok
                ? []
                : [...pipeline.lexErrors, ...pipeline.parseErrors, ...pipeline.semanticDiagnostics],
          },
          (_k, v) => (typeof v === "bigint" ? v.toString() : v),
        ),
      ),
    );
  });

  router.post("/format", (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const filePath = typeof req.body?.path === "string" ? req.body.path : ".aby";
    try {
      const formatted = filePath.endsWith(".abu") ? formatLegacyAbuya(code) : formatAbuya(code);
      res.status(200).json({ ok: true, formatted });
    } catch (err) {
      res.status(200).json({
        ok: false,
        formatted: code,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.post("/abuya/lsp", (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const uri = typeof req.body?.uri === "string" ? req.body.uri : "file:///main.aby";
    const line = typeof req.body?.line === "number" ? req.body.line : 1;
    const col = typeof req.body?.col === "number" ? req.body.col : 1;
    const prefix = typeof req.body?.prefix === "string" ? req.body.prefix : "";
    const diagnostics = lspServer.didOpen(uri, code, 1);
    res.status(200).json({
      diagnostics,
      symbols: lspServer.getDocumentSymbols(uri),
      hover: lspServer.hover(uri, line, col),
      completion: lspServer.completion(uri, prefix),
    });
  });

  // --------------------------------------------------------------------------
  // CLI & Streaming Telemetry Monitor (CPU% / RSS MB)
  // --------------------------------------------------------------------------
  router.post("/cli", async (req, res) => {
    const cmd = typeof req.body?.command === "string" ? req.body.command : "ring";
    const file = typeof req.body?.file === "string" ? req.body.file : "examples/abuya_independent.aby";
    const target = typeof req.body?.target === "string" ? req.body.target : "vm";
    const abs = resolveSafePath(rootDir, file);
    if (!abs || !fs.existsSync(abs)) {
      res.status(404).json({ ok: false, error: `File '${file}' not found` });
      return;
    }

    const cliArgs = ["tsx", path.join(rootDir, "src/cli.ts"), cmd, abs];
    if (cmd === "ger" || cmd === "build") {
      cliArgs.push("--target", target === "bytecode" ? "abyc" : target);
    }

    const child = spawn("npx", cliArgs, { cwd: rootDir, env: process.env });
    let stdout = "";
    let stderr = "";
    const samples: unknown[] = [];
    const mon = startProcessMonitor(child, (s) => samples.push(s), 60);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("close", (code) => {
      mon.stop();
      res.status(200).json({ ok: code === 0, exitCode: code ?? 1, stdout, stderr, telemetry: samples });
    });
  });

  router.post("/cli/stream", (req, res) => {
    const cmd = typeof req.body?.command === "string" ? req.body.command : "ring";
    const file = typeof req.body?.file === "string" ? req.body.file : "examples/abuya_independent.aby";
    const target = typeof req.body?.target === "string" ? req.body.target : "vm";
    const abs = resolveSafePath(rootDir, file);
    if (!abs || !fs.existsSync(abs)) {
      res.status(404).json({ ok: false, error: `File '${file}' not found` });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const cliArgs = ["tsx", path.join(rootDir, "src/cli.ts"), cmd, abs];
    if (cmd === "ger" || cmd === "build") {
      cliArgs.push("--target", target === "bytecode" ? "abyc" : target);
    }

    const child = spawn("npx", cliArgs, { cwd: rootDir, env: process.env });
    let stdout = "";
    let stderr = "";
    const mon = startProcessMonitor(
      child,
      (sample) => {
        sendEvent("telemetry", sample);
      },
      60,
    );

    child.stdout.on("data", (d) => {
      const txt = d.toString();
      stdout += txt;
      sendEvent("stdout", { text: txt });
    });
    child.stderr.on("data", (d) => {
      const txt = d.toString();
      stderr += txt;
      sendEvent("stderr", { text: txt });
    });

    child.on("close", (code) => {
      const allSamples = mon.stop();
      sendEvent("done", {
        ok: code === 0,
        exitCode: code ?? 1,
        stdout,
        stderr,
        samplesCount: allSamples.length,
      });
      res.end();
    });
  });

  // --------------------------------------------------------------------------
  // Test Runner & Explorer
  // --------------------------------------------------------------------------
  router.get("/tests/discover", (_req, res) => {
    const files = walkWorkspaceFiles(rootDir, rootDir);
    const suites: Array<{
      path: string;
      kind: "abu-test" | "aby-file";
      cases: Array<{ name: string; line: number }>;
    }> = [];

    for (const abs of files) {
      const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
      if (!rel.endsWith(".test.abu") && !rel.endsWith(".test.aby") && !rel.endsWith(".aby")) continue;
      if (rel.startsWith("bootstrap/")) continue;
      const src = fs.readFileSync(abs, "utf8");
      const lines = src.split(/\r?\n/);
      const cases: Array<{ name: string; line: number }> = [];
      lines.forEach((ln, idx) => {
        const fnMatch = /^\s*tich\s+((?:test_|pim_)[A-Za-z0-9_]+)\s*\(/.exec(ln);
        if (fnMatch) {
          cases.push({ name: fnMatch[1], line: idx + 1 });
        }
        const blockMatch = /^\s*test\.(?:case|test|kido)\(\s*"([^"]+)"/.exec(ln);
        if (blockMatch) {
          cases.push({ name: blockMatch[1], line: idx + 1 });
        }
      });
      if (rel.endsWith(".test.abu") || rel.endsWith(".test.aby") || cases.length > 0) {
        suites.push({
          path: rel,
          kind: rel.endsWith(".test.abu") ? "abu-test" : "aby-file",
          cases: cases.length > 0 ? cases : [{ name: "__main__", line: 1 }],
        });
      }
    }
    res.status(200).json({ suites });
  });

  router.post("/tests/run", async (req, res) => {
    const rel = typeof req.body?.path === "string" ? req.body.path : "";
    const abs = resolveSafePath(rootDir, rel);
    if (!abs || !fs.existsSync(abs)) {
      res.status(404).json({ ok: false, error: "Test file not found" });
      return;
    }
    const testSrc = fs.readFileSync(abs, "utf8");
    if (rel.endsWith(".test.abu")) {
      const pairedMainPath = abs.replace(/\.test\.abu$/, ".abu");
      const mainSrc = fs.existsSync(pairedMainPath) ? fs.readFileSync(pairedMainPath, "utf8") : "";
      const out = await runTestSuite(mainSrc, testSrc, {
        baseDir: path.dirname(abs),
        mainFilename: path.basename(pairedMainPath),
        testFilename: path.basename(abs),
      });
      res.status(200).json({ ok: out.code === 0, ...out });
      return;
    }

    // Pure .aby test file execution via RegisterVm
    const t0 = Date.now();
    const resAby = compileAndRunAbuya(testSrc, { target: "vm", trace: false });
    const durationMs = Math.max(1, Date.now() - t0);
    const passed = resAby.ok ? 1 : 0;
    const failed = resAby.ok ? 0 : 1;
    res.status(200).json({
      ok: resAby.ok,
      passed,
      failed,
      total: 1,
      durationMs,
      results: [
        {
          name: path.basename(rel),
          source: "main",
          status: resAby.ok ? "passed" : "failed",
          durationMs,
          assertions: 1,
          message: resAby.ok
            ? "Program exited cleanly"
            : resAby.execution?.error ||
              resAby.semanticDiagnostics[0]?.message ||
              resAby.parseErrors[0]?.message ||
              resAby.lexErrors[0]?.message ||
              "Execution failed",
          stdout: (resAby.execution?.stdout ?? []).join("\n"),
        },
      ],
      diagnostics: [...resAby.lexErrors, ...resAby.parseErrors, ...resAby.semanticDiagnostics],
      stderr: resAby.execution?.error ?? "",
    });
  });

  // --------------------------------------------------------------------------
  // Extensions & Themes + Desktop Installer Info
  // --------------------------------------------------------------------------
  router.get("/plugins", (_req, res) => {
    const installed: Array<{ id: string; name: string; version: string; source: string; themeId?: string }> = [];
    if (fs.existsSync(extDir)) {
      for (const f of fs.readdirSync(extDir)) {
        if (!f.endsWith(".json")) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(extDir, f), "utf8"));
          installed.push(parsed);
        } catch {
          // ignore malformed manifest
        }
      }
    }
    res.status(200).json({
      themes: [
        { id: "abuya-obsidian", name: "Abuya Obsidian (Default)", accent: "#2DD4BF", bg: "#0A0D12" },
        { id: "abuya-lolwe-dusk", name: "Nam Lolwe Dusk (Dholuo Highlighting)", accent: "#38BDF8", bg: "#090E17" },
        { id: "abuya-victoria-dusk", name: "Victoria Dusk", accent: "#38BDF8", bg: "#0B1120" },
        { id: "abuya-kisumu-solar", name: "Kisumu Warm Amber", accent: "#F59E0B", bg: "#120F0A" },
      ],
      installed,
    });
  });

  const marketplaceCatalog = [
    {
      id: "abuya-bio-toolkit",
      name: "Bioinformatics Toolkit",
      version: "1.2.0",
      publisher: "Yath Foundation",
      description: "Advanced FASTA parsing, dotplots, k-mer frequency analysis, and Neighbor-Joining phylogenetic trees.",
      downloads: 3420,
      rating: 4.9,
      category: "Bioinformatics",
    },
    {
      id: "abuya-ai-vector",
      name: "Rieko AI Neural & Tensor Math",
      version: "1.0.4",
      publisher: "Rieko Lab",
      description: "Tensor math, matrix operations, and neural net activation functions in pure Dholuo.",
      downloads: 2190,
      rating: 4.8,
      category: "AI",
    },
    {
      id: "abuya-uiux-tailwind",
      name: "Neno UI/UX Prototyping",
      version: "2.1.0",
      publisher: "Neno Studio",
      description: "Tailwind CSS export, WCAG contrast audits, and responsive component scaffolding.",
      downloads: 5100,
      rating: 5.0,
      category: "Plugins",
    },
    {
      id: "lolwe-dusk-theme",
      name: "Nam Lolwe Dusk Theme",
      version: "1.1.0",
      publisher: "Dholuo Language Foundation",
      description: "Deep lake-blue theme inspired by Nam Lolwe with syntax highlighting optimized for tone diacritics.",
      downloads: 8900,
      rating: 4.9,
      category: "Themes",
    },
    {
      id: "kisumu-warm-amber",
      name: "Kisumu Warm Amber Theme",
      version: "1.0.0",
      publisher: "Lake Basin Tech",
      description: "Warm amber and obsidian dark theme for comfortable late-night coding sessions.",
      downloads: 1450,
      rating: 4.7,
      category: "Themes",
    },
  ];

  router.get("/marketplace", (_req, res) => {
    res.status(200).json({ ok: true, catalog: marketplaceCatalog });
  });

  router.post("/extensions/uninstall", (req, res) => {
    const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
    if (!id) {
      res.status(400).json({ ok: false, error: "Extension ID required" });
      return;
    }
    const targetPath = path.join(extDir, `${id}.json`);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
      res.status(200).json({ ok: true, id });
    } else {
      res.status(404).json({ ok: false, error: "Extension not found" });
    }
  });

  router.post("/extensions/rate", (req, res) => {
    const id = typeof req.body?.id === "string" ? req.body.id.trim() : "";
    const rating = Number(req.body?.rating) || 5;
    res.status(200).json({ ok: true, id, rating });
  });

  router.post("/extensions/install-url", async (req, res) => {
    const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url)) {
      res.status(400).json({ ok: false, error: "Valid https:// extension manifest URL required" });
      return;
    }
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as Record<string, unknown>;
      const id = String(json.id || path.basename(url).replace(/[^a-zA-Z0-9_-]/g, "") || "ext");
      const record = {
        id,
        name: String(json.name || id),
        version: String(json.version || "1.0.0"),
        source: url,
        installedAt: new Date().toISOString(),
      };
      fs.mkdirSync(extDir, { recursive: true });
      fs.writeFileSync(path.join(extDir, `${id}.json`), JSON.stringify(record, null, 2));
      res.status(200).json({ ok: true, extension: record });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : "Install failed" });
    }
  });

  router.post("/extensions/install-local", (req, res) => {
    const manifestJson = req.body?.manifest;
    const rawName = typeof req.body?.name === "string" ? req.body.name : "local-abuya-extension";
    const id = rawName.replace(/[^a-zA-Z0-9_-]/g, "-") || "local-ext";
    const record = {
      id,
      name: String(manifestJson?.name || rawName),
      version: String(manifestJson?.version || "0.1.0"),
      source: "local-folder",
      installedAt: new Date().toISOString(),
    };
    fs.mkdirSync(extDir, { recursive: true });
    fs.writeFileSync(path.join(extDir, `${id}.json`), JSON.stringify(record, null, 2));
    res.status(200).json({ ok: true, extension: record });
  });

  const detectOsFromRequest = (req: express.Request): { osId: "windows" | "macos" | "linux"; arch: string; osName: string } => {
    const chPlat = String(req.headers["sec-ch-ua-platform"] || "").replace(/"/g, "");
    const chArch = String(req.headers["sec-ch-ua-arch"] || "").replace(/"/g, "");
    const ua = String(req.headers["user-agent"] || "");
    const combined = `${chPlat} ${ua}`.toLowerCase();
    let osId: "windows" | "macos" | "linux" = "linux";
    if (/win|windows/.test(combined)) osId = "windows";
    else if (/mac|darwin|iphone|ipad/.test(combined)) osId = "macos";
    else if (/linux|x11|cros|android/.test(combined)) osId = "linux";

    const archRaw = `${chArch} ${ua}`.toLowerCase();
    let arch = "x64";
    if (/arm64|aarch64/.test(archRaw)) arch = "arm64";
    else if (osId === "macos") arch = "Universal (arm64/x64)";
    else if (/i686|i386/.test(archRaw) && !/win64|wow64|x64|x86_64|amd64/.test(archRaw)) arch = "x86";

    const osName = osId === "windows" ? "Windows" : osId === "macos" ? "macOS" : "Linux";
    return { osId, arch, osName };
  };

  router.get("/installer/info", (req, res) => {
    const detected = detectOsFromRequest(req);
    const platforms = [
      { id: "linux", label: "Linux (AppImage / CLI Bundle)", filename: "abuya-studio-linux.zip", arch: "x64" },
      { id: "macos", label: "macOS (Universal Bundle)", filename: "abuya-studio-macos.zip", arch: "arm64/x64" },
      { id: "windows", label: "Windows (Portable Bundle)", filename: "abuya-studio-windows.zip", arch: "x64" },
    ].map((p) => ({ ...p, recommended: p.id === detected.osId }));
    res.status(200).json({
      appName: "Abuya Studio",
      version: "0.2.0",
      detected: {
        ...detected,
        recommendedUrl: `/api/ide/installer/download/${detected.osId}?arch=${encodeURIComponent(detected.arch)}`,
      },
      platforms,
    });
  });

  router.get("/installer/download/:platform", async (req, res) => {
    const requested = (req.params.platform || "auto").toLowerCase();
    const detected = detectOsFromRequest(req);
    const platform: "windows" | "macos" | "linux" =
      requested === "auto"
        ? detected.osId
        : requested === "windows" || requested === "macos" || requested === "linux"
          ? requested
          : detected.osId;
    const arch = typeof req.query.arch === "string" && req.query.arch ? req.query.arch : detected.arch;
    const osLabel = platform === "windows" ? "Windows" : platform === "macos" ? "macOS" : "Linux";

    const zip = new JSZip();
    zip.file(
      "README.txt",
      [
        `Abuya Studio (${osLabel} · ${arch}) Desktop Bundle`,
        `Auto-detected target: ${platform} (${arch})`,
        "",
        "Quick Start:",
        platform === "windows"
          ? "  1. Double-click install-windows.bat (or run in PowerShell/CMD)"
          : platform === "macos"
            ? "  1. Double-click install-macos.command (or run: bash install-macos.command)"
            : "  1. Run: bash install-linux.sh",
        "  2. Manual start: npm install && npm run build && npm start",
        "  3. CLI: npx abuya ring examples/abuya_independent.aby",
        "",
      ].join("\n"),
    );

    if (platform === "windows") {
      zip.file(
        "install-windows.bat",
        `@echo off\r\necho === Abuya Studio (${osLabel} ${arch}) Setup ===\r\ncall npm install\r\ncall npm run build\r\ncall npm start\r\n`,
      );
    } else if (platform === "macos") {
      zip.file(
        "install-macos.command",
        `#!/usr/bin/env bash\nset -e\ncd "$(dirname "$0")"\necho "=== Abuya Studio (${osLabel} ${arch}) Setup ==="\nnpm install && npm run build && npm start\n`,
        { unixPermissions: "755" },
      );
    } else {
      zip.file(
        "install-linux.sh",
        `#!/usr/bin/env bash\nset -e\necho "=== Abuya Studio (${osLabel} ${arch}) Setup ==="\nnpm install && npm run build && npm start\n`,
        { unixPermissions: "755" },
      );
    }

    const pkgPath = path.join(rootDir, "package.json");
    if (fs.existsSync(pkgPath)) zip.file("package.json", fs.readFileSync(pkgPath, "utf8"));
    const rtH = path.join(rootDir, "runtime", "abuya_rt.h");
    if (fs.existsSync(rtH)) zip.file("runtime/abuya_rt.h", fs.readFileSync(rtH, "utf8"));
    const electronMain = path.join(rootDir, "electron", "main.ts");
    if (fs.existsSync(electronMain)) zip.file("electron/main.ts", fs.readFileSync(electronMain, "utf8"));

    const buf = await zip.generateAsync({ type: "nodebuffer" });
    res.setHeader("Content-Disposition", `attachment; filename="abuya-studio-${platform}.zip"`);
    res.status(200).type("application/zip").send(buf);
  });

  // --------------------------------------------------------------------------
  // Git Version Control + Commit DAG History + GitHub Sync
  // --------------------------------------------------------------------------
  router.get("/git/status", (_req, res) => {
    if (!hasGitRepo(rootDir)) {
      res.status(200).json({
        initialized: false,
        branch: "",
        remoteUrl: "",
        files: [],
        ahead: 0,
        behind: 0,
      });
      return;
    }

    const br = runGit(rootDir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const branch = br.ok ? br.stdout.trim() : "main";
    const remoteUrl = getGitRemoteUrl(rootDir, "origin");

    const st = runGit(rootDir, ["status", "--porcelain"]);
    const files: GitStatusFile[] = [];
    if (st.ok) {
      for (const line of st.stdout.split(/\r?\n/)) {
        if (!line || line.length < 4) continue;
        const x = line[0];
        const y = line[1];
        const filePath = line.slice(3).trim();
        const staged = x !== " " && x !== "?";
        const code = staged ? x : y === "?" ? "U" : y;
        files.push({ path: filePath, status: code, staged });
      }
    }

    res.status(200).json({
      initialized: true,
      branch,
      remoteUrl,
      files,
      ahead: 0,
      behind: 0,
    });
  });

  router.post("/git/init", (_req, res) => {
    if (!hasGitRepo(rootDir)) {
      const initRes = runGit(rootDir, ["init", "-b", "main"]);
      if (!initRes.ok) {
        const fallback = runGit(rootDir, ["init"]);
        if (!fallback.ok) {
          res.status(500).json({ ok: false, error: fallback.stderr });
          return;
        }
      }
      runGit(rootDir, ["config", "user.name", "Abuya Developer"]);
      runGit(rootDir, ["config", "user.email", "dev@abuya.local"]);
    }
    res.status(200).json({ ok: true });
  });

  router.post("/git/stage", (req, res) => {
    if (!hasGitRepo(rootDir)) {
      res.status(400).json({ ok: false, error: "Git repository not initialized" });
      return;
    }
    const action = req.body?.action === "unstage" ? "unstage" : "stage";
    const targetPath = typeof req.body?.path === "string" ? req.body.path : ".";
    const r =
      action === "unstage"
        ? runGit(rootDir, ["restore", "--staged", "--", targetPath])
        : runGit(rootDir, ["add", "--", targetPath]);
    res.status(200).json({ ok: r.ok, error: r.stderr || undefined });
  });

  router.post("/git/commit", (req, res) => {
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!message) {
      res.status(400).json({ ok: false, error: "Commit message required" });
      return;
    }
    if (!hasGitRepo(rootDir)) {
      runGit(rootDir, ["init", "-b", "main"]);
      runGit(rootDir, ["config", "user.name", "Abuya Developer"]);
      runGit(rootDir, ["config", "user.email", "dev@abuya.local"]);
    }
    if (req.body?.stageAll !== false) {
      runGit(rootDir, ["add", "-A"]);
    }
    const r = runGit(rootDir, ["commit", "-m", message]);
    res.status(200).json({ ok: r.ok, stdout: r.stdout, error: r.ok ? undefined : r.stderr });
  });

  router.get("/git/history", (req, res) => {
    if (!hasGitRepo(rootDir)) {
      res.status(200).json({ initialized: false, commits: [] });
      return;
    }
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const format = "%H%x1f%h%x1f%P%x1f%an%x1f%ai%x1f%s%x1f%D";
    const r = runGit(rootDir, ["log", `--max-count=${limit}`, `--pretty=format:${format}`]);
    if (!r.ok) {
      res.status(200).json({ initialized: true, commits: [] });
      return;
    }
    const commits: GitCommitSummary[] = r.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [hash, shortHash, parentsStr, author, date, message, refs] = line.split("\x1f");
        return {
          hash: hash || "",
          shortHash: shortHash || "",
          parents: (parentsStr || "").trim() ? parentsStr.trim().split(/\s+/) : [],
          author: author || "Abuya Dev",
          date: date || "",
          message: message || "",
          refs: refs || "",
        };
      });
    res.status(200).json({ initialized: true, commits });
  });

  router.get("/git/commit/:hash/diff", (req, res) => {
    if (!hasGitRepo(rootDir)) {
      res.status(200).json({ diff: "" });
      return;
    }
    const hash = String(req.params.hash || "").replace(/[^a-fA-F0-9]/g, "");
    if (!hash) {
      res.status(400).json({ error: "Invalid commit hash" });
      return;
    }
    const r = runGit(rootDir, ["show", "--stat", "--patch", hash]);
    res.status(200).json({ ok: r.ok, diff: r.stdout || r.stderr });
  });

  router.get("/git/diff", (req, res) => {
    if (!hasGitRepo(rootDir)) {
      res.status(200).json({ diff: "" });
      return;
    }
    const filePath = typeof req.query.path === "string" ? req.query.path : "";
    const args = filePath ? ["diff", "HEAD", "--", filePath] : ["diff", "HEAD"];
    const r = runGit(rootDir, args);
    res.status(200).json({ ok: r.ok, diff: r.stdout || "" });
  });

  router.post("/git/sync", async (req, res) => {
    const action = req.body?.action === "pull" ? "pull" : "push";
    const remoteUrl = typeof req.body?.remoteUrl === "string" ? req.body.remoteUrl.trim() : "";
    const branch = typeof req.body?.branch === "string" && req.body.branch.trim() ? req.body.branch.trim() : "main";
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";

    if (!hasGitRepo(rootDir)) {
      res.status(400).json({ ok: false, error: "Initialize a git repository before syncing with GitHub." });
      return;
    }

    if (remoteUrl) {
      const remList = runGit(rootDir, ["remote"]);
      const remotes = remList.ok
        ? remList.stdout
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      if (remotes.includes("origin")) {
        runGit(rootDir, ["remote", "set-url", "origin", remoteUrl]);
      } else {
        runGit(rootDir, ["remote", "add", "origin", remoteUrl]);
      }
    }

    const activeRemoteUrl = getGitRemoteUrl(rootDir, "origin");
    if (!activeRemoteUrl) {
      res.status(400).json({ ok: false, error: "No GitHub remote URL configured for 'origin'." });
      return;
    }

    const args: string[] = [];
    if (token) {
      const basicB64 = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
      args.push("-c", `http.extraHeader=AUTHORIZATION: basic ${basicB64}`);
    }
    if (action === "pull") {
      args.push("pull", "--rebase", "origin", branch);
    } else {
      args.push("push", "-u", "origin", branch);
    }

    const syncRes = await runGitAsync(rootDir, args);
    res.status(200).json({
      ok: syncRes.ok,
      action,
      branch,
      remoteUrl: scrubPatFromText(activeRemoteUrl, token),
      stdout: scrubPatFromText(syncRes.stdout, token),
      stderr: scrubPatFromText(syncRes.stderr, token),
    });
  });

  router.post("/bootstrap", async (_req, res) => {
    try {
      const result = await runBootstrapPipeline({ rootDir });
      res.status(200).json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return router;
}

export function attachIdePtyWebSocket(server: http.Server, rootDir: string): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    if (!req.url || !req.url.startsWith("/api/ide/pty")) {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.send("\x1b[36mAbuya Studio Terminal\x1b[0m — Dholuo CLI Ready (`abuya ring <file.aby>`)\r\n$ ");
      let lineBuf = "";

      const runLine = (rawCmd: string) => {
        const trimmed = rawCmd.trim();
        if (!trimmed) {
          ws.send("\r\n$ ");
          return;
        }
        ws.send("\r\n");
        const parts = trimmed.split(/\s+/);
        let cmd = parts[0];
        let args = parts.slice(1);
        if (cmd === "abuya" || cmd === "luo") {
          cmd = "npx";
          args = ["tsx", path.join(rootDir, "src/cli.ts"), ...args];
        }
        const child = spawn(cmd, args, { cwd: rootDir, env: process.env, shell: false });
        child.stdout.on("data", (chunk) => ws.send(String(chunk).replace(/\n/g, "\r\n")));
        child.stderr.on("data", (chunk) => ws.send(`\x1b[31m${String(chunk).replace(/\n/g, "\r\n")}\x1b[0m`));
        child.on("error", (err) => {
          ws.send(`\x1b[31m${err.message}\x1b[0m\r\n$ `);
        });
        child.on("close", () => {
          ws.send("$ ");
        });
      };

      ws.on("message", (msg) => {
        const str = String(msg);
        if (str === "\r" || str === "\n") {
          const toRun = lineBuf;
          lineBuf = "";
          runLine(toRun);
        } else if (str === "\x7f" || str === "\b") {
          if (lineBuf.length > 0) {
            lineBuf = lineBuf.slice(0, -1);
            ws.send("\b \b");
          }
        } else if (str.includes("\n")) {
          runLine(str);
        } else {
          lineBuf += str;
          ws.send(str);
        }
      });
    });
  });
}
