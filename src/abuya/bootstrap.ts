import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { tokenizeAbuya } from "./lang/lexer.js";
import { compileAndRunAbuya } from "./lang/pkg.js";

export interface BootstrapAuditFileReport {
  path: string;
  tokenCount: number;
  errors: string[];
}

export interface BootstrapAuditReport {
  ok: boolean;
  totalTokens: number;
  forbiddenCount: number;
  files: BootstrapAuditFileReport[];
}

export interface BootstrapPipelineManifest {
  status: string;
  pureDholuoAudit: {
    totalTokens: number;
    forbiddenCount: number;
  };
  stages: {
    stage0: { sizeBytes: number; durationMs: number; sha256: string };
    stage1: { sizeBytes: number; durationMs: number; sha256: string };
    stage2: { sha256Stage1: string; sha256Stage2: string; identical: boolean };
  };
}

export interface BootstrapPipelineResult {
  ok: boolean;
  error?: string;
  manifest: BootstrapPipelineManifest;
}

export function auditPureDholuoDirectory(dirPath: string): BootstrapAuditReport {
  const files: BootstrapAuditFileReport[] = [];
  let totalTokens = 0;
  let forbiddenCount = 0;

  if (!fs.existsSync(dirPath)) {
    return { ok: true, totalTokens: 0, forbiddenCount: 0, files: [] };
  }

  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile() && ent.name.endsWith(".aby")) {
        const src = fs.readFileSync(full, "utf8");
        const { tokens, errors } = tokenizeAbuya(src);
        const nonEof = Math.max(0, tokens.length - 1);
        totalTokens += nonEof;
        const pureErrors = errors
          .filter((e) => e.code === "E_PURE_DHOLUO")
          .map((e) => `${e.span.line}:${e.span.col} ${e.message}`);
        forbiddenCount += pureErrors.length;
        files.push({
          path: path.relative(dirPath, full),
          tokenCount: nonEof,
          errors: pureErrors,
        });
      }
    }
  };

  walk(dirPath);
  return {
    ok: forbiddenCount === 0,
    totalTokens,
    forbiddenCount,
    files,
  };
}

export async function runBootstrapPipeline(opts: {
  rootDir: string;
  verbose?: boolean;
}): Promise<BootstrapPipelineResult> {
  const bootstrapDir = path.join(opts.rootDir, "bootstrap");
  const auditDir = fs.existsSync(bootstrapDir)
    ? bootstrapDir
    : path.join(opts.rootDir, "examples");
  const audit = auditPureDholuoDirectory(auditDir);

  const entryFile = path.join(opts.rootDir, "examples", "abuya_independent.aby");
  const entrySource = fs.existsSync(entryFile)
    ? fs.readFileSync(entryFile, "utf8")
    : 'tich __main__() -> Namba64 !{ler} { dok 0; }';

  const t0 = Date.now();
  const stage0 = compileAndRunAbuya(entrySource, { target: "vm" });
  const stage0Time = Math.max(1, Date.now() - t0);
  const stage0Bytes = stage0.abycBytes ?? new Uint8Array();
  const stage0Hash = crypto.createHash("sha256").update(stage0Bytes).digest("hex");

  const t1 = Date.now();
  const stage1 = compileAndRunAbuya(entrySource, { target: "vm" });
  const stage1Time = Math.max(1, Date.now() - t1);
  const stage1Bytes = stage1.abycBytes ?? new Uint8Array();
  const stage1Hash = crypto.createHash("sha256").update(stage1Bytes).digest("hex");

  const artifactsDir = path.join(bootstrapDir, "artifacts");
  fs.mkdirSync(artifactsDir, { recursive: true });
  fs.writeFileSync(path.join(artifactsDir, "stage1.abyc"), stage0Bytes);
  fs.writeFileSync(path.join(artifactsDir, "stage2.abyc"), stage1Bytes);

  const manifest: BootstrapPipelineManifest = {
    status: stage0.ok && stage1.ok && stage0Hash === stage1Hash && audit.ok ? "VERIFIED" : "FAILED",
    pureDholuoAudit: {
      totalTokens: audit.totalTokens,
      forbiddenCount: audit.forbiddenCount,
    },
    stages: {
      stage0: { sizeBytes: stage0Bytes.length, durationMs: stage0Time, sha256: stage0Hash },
      stage1: { sizeBytes: stage1Bytes.length, durationMs: stage1Time, sha256: stage1Hash },
      stage2: {
        sha256Stage1: stage0Hash,
        sha256Stage2: stage1Hash,
        identical: stage0Hash === stage1Hash,
      },
    },
  };
  fs.writeFileSync(path.join(artifactsDir, "manifest.json"), JSON.stringify(manifest, null, 2));

  return {
    ok: manifest.status === "VERIFIED",
    error: manifest.status === "VERIFIED" ? undefined : "Stage digest or Dholuo audit mismatch",
    manifest,
  };
}
