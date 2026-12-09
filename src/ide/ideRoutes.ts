import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocketServer } from "ws";
import { debugSource } from "../abuya/debugger.js";
import { visualizeAbuyaAst } from "../abuya/lang/ast_visualizer.js";
import { compileAndRunAbuya, type RuntimeTraceReport } from "../abuya/lang/pkg.js";
import type { AllocationRecord } from "../abuya/lang/runtime.js";
import type { RuntimeScopeFrame, RuntimeVariableEntry, VmStepSnapshot } from "../abuya/lang/vm.js";

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "dist-electron", "target", ".aistudio"]);

interface FileEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileEntry[];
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
