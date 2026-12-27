import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deserializeAbyc } from "./lang/codegen.js";
import { tokenizeAbuya } from "./lang/lexer.js";
import { compileAndRunAbuya } from "./lang/pkg.js";
import { RegisterVm } from "./lang/vm.js";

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
    stage2: {
      sha256Stage1: string;
      sha256Stage2: string;
      sha256Stage3?: string;
      nativeSha256?: string;
      identical: boolean;
    };
  };
}

export interface BootstrapPipelineResult {
  ok: boolean;
  error?: string;
  manifest: BootstrapPipelineManifest;
}

function sha256Hex(data: Uint8Array | Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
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

  const entryFile = path.join(bootstrapDir, "compiler.aby");
  if (!fs.existsSync(entryFile)) {
    throw new Error(`Bootstrap compiler entry file not found: ${entryFile}`);
  }
  const compilerSource = fs.readFileSync(entryFile, "utf8");
  const fullCaps = ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "sawa", "yath"] as const;

  const artifactsDir = path.join(bootstrapDir, "artifacts");
  fs.mkdirSync(artifactsDir, { recursive: true });
  const stage1AbycPath = path.join(artifactsDir, "stage1.abyc");
  const stage2AbycPath = path.join(artifactsDir, "stage2.abyc");

  // Stage 0: Host TypeScript Compiler -> compile bootstrap/compiler.aby -> stage1.abyc
  const t0 = Date.now();
  const stage0 = compileAndRunAbuya(compilerSource, {
    target: "vm",
    optimize: true,
    capabilities: [...fullCaps],
  });
  const stage0Time = Math.max(1, Date.now() - t0);
  if (!stage0.ok || !stage0.abycBytes || !stage0.bytecode) {
    const diag = [
      ...stage0.lexErrors.map((e) => `[LEX] ${e.message}`),
      ...stage0.parseErrors.map((e) => `[PARSE] ${e.message}`),
      ...stage0.semanticDiagnostics.map((e) => `[SEMA] ${e.message}`),
    ];
    if (stage0.execution?.error) diag.push(`[VM] ${stage0.execution.error}`);
    throw new Error(`Stage 0 compilation of bootstrap/compiler.aby failed:\n${diag.join("\n")}`);
  }
  const stage1Bytes = stage0.abycBytes;
  const stage1Hash = sha256Hex(stage1Bytes);
  fs.writeFileSync(stage1AbycPath, stage1Bytes);

  const nativeName = process.platform === "win32" ? "abuya-native.exe" : "abuya-native";
  const nativeVmBin = path.join(artifactsDir, nativeName);
  const useNative = fs.existsSync(nativeVmBin);

  // Stage 1: Execute stage1.abyc -> compile bootstrap/compiler.aby -> stage2.abyc
  const t1 = Date.now();
  if (useNative) {
    execFileSync(nativeVmBin, [stage1AbycPath, entryFile, stage2AbycPath], {
      cwd: opts.rootDir,
      encoding: "utf8",
    });
  } else {
    const vm1 = new RegisterVm(stage0.bytecode, { capabilities: [...fullCaps] });
    const stage1VmRes = vm1.run({
      capabilities: [...fullCaps],
      maxSteps: 50_000_000,
      args: ["abuya-stage1", entryFile, stage2AbycPath],
    });
    if (!stage1VmRes.ok) {
      throw new Error(
        `Stage 1 self-hosted compilation failed: ${stage1VmRes.error ?? "stage2.abyc was not emitted"}`,
      );
    }
  }
  const stage1Time = Math.max(1, Date.now() - t1);

  if (!fs.existsSync(stage2AbycPath)) {
    throw new Error("Stage 1 self-hosted compilation failed: stage2.abyc was not emitted");
  }
  const stage2Bytes = fs.readFileSync(stage2AbycPath);
  const stage2Hash = sha256Hex(stage2Bytes);
  const stage2Mod = deserializeAbyc(stage2Bytes);

  // Stage 2: Execute stage2.abyc -> stage3.abyc
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "abuya-stage3-"));
  const stage3AbycPath = path.join(tmpDir, "stage3.abyc");
  let stage3Hash = "";
  let nativeHash: string | undefined;
  let nativeMatch = true;

  try {
    if (useNative) {
      execFileSync(nativeVmBin, [stage2AbycPath, entryFile, stage3AbycPath], {
        cwd: opts.rootDir,
        encoding: "utf8",
      });
    } else {
      const vm2 = new RegisterVm(stage2Mod, { capabilities: [...fullCaps] });
      const stage2VmRes = vm2.run({
        capabilities: [...fullCaps],
        maxSteps: 50_000_000,
        args: ["abuya-stage2", entryFile, stage3AbycPath],
      });
      if (!stage2VmRes.ok) {
        throw new Error(
          `Stage 2 fixed-point run failed: ${stage2VmRes.error ?? "stage3.abyc was not emitted"}`,
        );
      }
    }
    if (!fs.existsSync(stage3AbycPath)) {
      throw new Error("Stage 2 fixed-point run failed: stage3.abyc was not emitted");
    }
    const stage3Bytes = fs.readFileSync(stage3AbycPath);
    stage3Hash = sha256Hex(stage3Bytes);
    if (useNative) {
      nativeHash = stage3Hash;
      nativeMatch = nativeHash === stage2Hash && stage3Bytes.length === stage2Bytes.length;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const identical =
    stage1Hash === stage2Hash &&
    stage2Hash === stage3Hash &&
    stage1Bytes.length === stage2Bytes.length &&
    nativeMatch;

  const manifest: BootstrapPipelineManifest = {
    status: identical && audit.ok ? "VERIFIED" : "FAILED",
    pureDholuoAudit: {
      totalTokens: audit.totalTokens,
      forbiddenCount: audit.forbiddenCount,
    },
    stages: {
      stage0: { sizeBytes: stage1Bytes.length, durationMs: stage0Time, sha256: stage1Hash },
      stage1: { sizeBytes: stage2Bytes.length, durationMs: stage1Time, sha256: stage2Hash },
      stage2: {
        sha256Stage1: stage1Hash,
        sha256Stage2: stage2Hash,
        sha256Stage3: stage3Hash,
        ...(nativeHash ? { nativeSha256: nativeHash } : {}),
        identical,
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
