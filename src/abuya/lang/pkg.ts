import crypto from "node:crypto";
import {
  compileMirToBytecode,
  disassembleBytecode,
  emitLlvmFromMir,
  emitWasmFromMir,
  serializeAbyc,
  type AbuyaBytecodeModule,
} from "./codegen.js";
import { tokenizeAbuya, type AbuyaToken, type LexError } from "./lexer.js";
import { formatMirText, lowerAstToMir, optimizeMir, type MirModule } from "./mir.js";
import { AbuyaParser, type ParseError } from "./parser.js";
import { AbuyaSemanticAnalyzer, type SemanticDiagnostic, type SemaResult } from "./sema.js";
import { ABUYA_LANGUAGE_IDENTITY, type EffectKind } from "./spec.js";
import { formatSsaText, lowerAstToSsa, optimizeAbuyaSsa, type AbuyaSsaModule } from "./ssa.js";
import { buildSsaVisualGraph, renderSsaGraphDot, renderSsaGraphSvg, type SsaVisualGraph } from "./visualizer.js";
import { AbuyaDebuggerProfiler, type ProfileReport } from "./debugger.js";
import { FfiRegistry } from "./stdlib_ffi.js";
import { RegisterVm, type VmExecutionResult, type VmStepSnapshot, type VmTraceHook } from "./vm.js";

export interface AbuyaManifest {
  package: {
    name: string;
    version: string;
    edition: string;
    entry: string;
    targets: Array<"bytecode" | "wasm" | "llvm">;
  };
  capabilities: {
    allowed: EffectKind[];
  };
  dependencies: Record<string, { version: string; source: string }>;
}

export interface AbuyaLockEntry {
  name: string;
  version: string;
  source: string;
  checksumSha256: string;
}

export interface AbuyaLockfile {
  lockVersion: 1;
  specVersion: string;
  packageName: string;
  manifestSha256: string;
  packages: AbuyaLockEntry[];
}

export interface RuntimeTraceReport {
  mode: "vm" | "interpreter";
  snapshots: VmStepSnapshot[];
  profile: ProfileReport;
  truncated: boolean;
}

export interface AbuyaCompileRunOptions {
  target?: "vm" | "wasm" | "llvm" | "all";
  capabilities?: EffectKind[];
  optimize?: boolean;
  maxSteps?: number;
  args?: string[];
  ffi?: FfiRegistry;
  traceHook?: VmTraceHook;
  trace?: boolean;
  maxSnapshots?: number;
}

export interface AbuyaPipelineResult {
  ok: boolean;
  stageFailed?: "lex" | "parse" | "sema" | "vm";
  tokens: AbuyaToken[];
  lexErrors: LexError[];
  parseErrors: ParseError[];
  semanticDiagnostics: SemanticDiagnostic[];
  sema?: SemaResult;
  ssa?: AbuyaSsaModule;
  ssaText?: string;
  ssaSvg?: string;
  ssaDot?: string;
  ssaVisualGraph?: SsaVisualGraph;
  mir?: MirModule;
  mirText?: string;
  bytecode?: AbuyaBytecodeModule;
  abycBytes?: Uint8Array;
  disassembly?: string;
  wasm?: { wat: string; bytes: Uint8Array };
  llvm?: { ir: string };
  execution?: VmExecutionResult;
  runtimeTrace?: RuntimeTraceReport;
}

export function compileAndRunAbuya(source: string, opts: AbuyaCompileRunOptions = {}): AbuyaPipelineResult {
  const { tokens, errors: lexErrors } = tokenizeAbuya(source);
  if (lexErrors.length > 0) {
    return {
      ok: false,
      stageFailed: "lex",
      tokens,
      lexErrors,
      parseErrors: [],
      semanticDiagnostics: [],
    };
  }

  const parser = new AbuyaParser(tokens);
  const { program, errors: parseErrors } = parser.parseProgram();
  if (parseErrors.length > 0) {
    return {
      ok: false,
      stageFailed: "parse",
      tokens,
      lexErrors,
      parseErrors,
      semanticDiagnostics: [],
    };
  }

  const analyzer = new AbuyaSemanticAnalyzer(undefined, opts.capabilities ?? ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "yath"]);
  const sema = analyzer.analyze(program);
  if (!sema.ok) {
    return {
      ok: false,
      stageFailed: "sema",
      tokens,
      lexErrors,
      parseErrors,
      semanticDiagnostics: sema.diagnostics,
      sema,
    };
  }

  // Algorithmic component: Static Single-Assignment (SSA) form with phi nodes & optimization passes
  const rawSsa = lowerAstToSsa(program);
  const ssa = opts.optimize === false ? rawSsa : optimizeAbuyaSsa(rawSsa);
  const ssaText = formatSsaText(ssa);
  const primaryFn = ssa.functions.find((f) => f.name !== "__main__") ?? ssa.functions[0];
  const ssaVisualGraph = primaryFn ? buildSsaVisualGraph(primaryFn) : undefined;
  const ssaSvg = primaryFn ? renderSsaGraphSvg(primaryFn) : undefined;
  const ssaDot = renderSsaGraphDot(ssa);

  // Single Source of Truth: lower validated AST -> MIR -> optional optimize -> emit all backends
  const rawMir = lowerAstToMir(program);
  const mir = opts.optimize === false ? rawMir : optimizeMir(rawMir);
  const mirText = formatMirText(mir);

  const target = opts.target ?? "vm";
  const bytecode = compileMirToBytecode(mir);
  const abycBytes = serializeAbyc(bytecode);
  const disassembly = disassembleBytecode(bytecode);

  const wasm = target === "wasm" || target === "all" ? emitWasmFromMir(mir) : undefined;
  const llvm = target === "llvm" || target === "all" ? emitLlvmFromMir(mir) : undefined;

  let execution: VmExecutionResult | undefined;
  let runtimeTrace: RuntimeTraceReport | undefined;
  if (target === "vm" || target === "all") {
    const caps = opts.capabilities ?? ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "yath"];
    if (opts.trace && !opts.traceHook && !opts.ffi && !opts.args) {
      const profiler = new AbuyaDebuggerProfiler();
      const traced = profiler.runWithTrace(bytecode, {
        capabilities: caps,
        maxSteps: opts.maxSteps ?? 10_000,
        captureSnapshots: true,
        maxSnapshots: opts.maxSnapshots ?? 600,
      });
      execution = traced.execution;
      runtimeTrace = {
        mode: "vm",
        snapshots: traced.snapshots,
        profile: traced.profile,
        truncated: Boolean(traced.truncated),
      };
    } else {
      const vm = new RegisterVm(bytecode, {
        capabilities: caps,
        ffi: opts.ffi,
      });
      execution = vm.run({
        capabilities: opts.capabilities,
        maxSteps: opts.maxSteps,
        args: opts.args,
        traceHook: opts.traceHook,
      });
    }
    if (!execution.ok) {
      return {
        ok: false,
        stageFailed: "vm",
        tokens,
        lexErrors,
        parseErrors,
        semanticDiagnostics: sema.diagnostics,
        sema,
        ssa,
        ssaText,
        ssaSvg,
        ssaDot,
        ssaVisualGraph,
        mir,
        mirText,
        bytecode,
        abycBytes,
        disassembly,
        wasm,
        llvm,
        execution,
        runtimeTrace,
      };
    }
  }

  return {
    ok: true,
    tokens,
    lexErrors,
    parseErrors,
    semanticDiagnostics: sema.diagnostics,
    sema,
    ssa,
    ssaText,
    ssaSvg,
    ssaDot,
    ssaVisualGraph,
    mir,
    mirText,
    bytecode,
    abycBytes,
    disassembly,
    wasm,
    llvm,
    execution,
    runtimeTrace,
  };
}

export function createDefaultManifest(name: string): AbuyaManifest {
  return {
    package: {
      name,
      version: "0.1.0",
      edition: "2026",
      entry: "src/main.aby",
      targets: ["bytecode", "wasm", "llvm"],
    },
    capabilities: {
      allowed: ["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "yath"],
    },
    dependencies: {},
  };
}

export function serializeAbuyaToml(manifest: AbuyaManifest): string {
  const lines: string[] = [
    "[package]",
    `name = "${manifest.package.name}"`,
    `version = "${manifest.package.version}"`,
    `edition = "${manifest.package.edition}"`,
    `entry = "${manifest.package.entry}"`,
    `targets = [${manifest.package.targets.map((t) => `"${t}"`).join(", ")}]`,
    "",
    "[capabilities]",
    `allowed = [${manifest.capabilities.allowed.map((c) => `"${c}"`).join(", ")}]`,
    "",
    "[dependencies]",
  ];
  for (const [dep, info] of Object.entries(manifest.dependencies)) {
    lines.push(`${dep} = { version = "${info.version}", source = "${info.source}" }`);
  }
  return lines.join("\n") + "\n";
}

export function parseAbuyaToml(tomlText: string): AbuyaManifest {
  const manifest = createDefaultManifest("abuya-app");
  let section = "";

  for (const rawLine of tomlText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const secMatch = /^\[([^\]]+)\]$/.exec(line);
    if (secMatch) {
      section = secMatch[1].trim();
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    const val = kv[2].trim();

    if (section === "package") {
      const strVal = /^"(.*)"$/.exec(val)?.[1];
      if (key === "name" && strVal) manifest.package.name = strVal;
      else if (key === "version" && strVal) manifest.package.version = strVal;
      else if (key === "edition" && strVal) manifest.package.edition = strVal;
      else if (key === "entry" && strVal) manifest.package.entry = strVal;
      else if (key === "targets" && val.startsWith("[")) {
        const parsed = Array.from(val.matchAll(/"([^"]+)"/g)).map((m) => m[1]) as Array<
          "bytecode" | "wasm" | "llvm"
        >;
        if (parsed.length > 0) manifest.package.targets = parsed;
      }
    } else if (section === "capabilities" && key === "allowed" && val.startsWith("[")) {
      const parsed = Array.from(val.matchAll(/"([^"]+)"/g)).map((m) => m[1]) as EffectKind[];
      if (parsed.length > 0) manifest.capabilities.allowed = parsed;
    } else if (section === "dependencies") {
      const verMatch = /version\s*=\s*"([^"]+)"/.exec(val);
      const srcMatch = /source\s*=\s*"([^"]+)"/.exec(val);
      const plainStr = /^"(.*)"$/.exec(val)?.[1];
      manifest.dependencies[key] = {
        version: verMatch?.[1] ?? plainStr ?? "0.1.0",
        source: srcMatch?.[1] ?? "registry+abuya",
      };
    }
  }

  return manifest;
}

export function generateAbuyaLockfile(manifest: AbuyaManifest): AbuyaLockfile {
  const serialized = serializeAbuyaToml(manifest);
  const manifestSha256 = crypto.createHash("sha256").update(serialized, "utf8").digest("hex");
  const packages: AbuyaLockEntry[] = Object.keys(manifest.dependencies)
    .sort()
    .map((name) => {
      const dep = manifest.dependencies[name];
      const checksumSha256 = crypto
        .createHash("sha256")
        .update(`${name}@${dep.version}:${dep.source}`, "utf8")
        .digest("hex");
      return {
        name,
        version: dep.version,
        source: dep.source,
        checksumSha256,
      };
    });

  return {
    lockVersion: 1,
    specVersion: ABUYA_LANGUAGE_IDENTITY.specVersion,
    packageName: manifest.package.name,
    manifestSha256,
    packages,
  };
}

export function verifyAbuyaLockfile(manifest: AbuyaManifest, lock: AbuyaLockfile): { valid: boolean; reason?: string } {
  const expected = generateAbuyaLockfile(manifest);
  if (expected.manifestSha256 !== lock.manifestSha256) {
    return { valid: false, reason: "Abuya.toml manifest SHA-256 differs from Abuya.lock" };
  }
  if (expected.packages.length !== lock.packages.length) {
    return { valid: false, reason: "Dependency count mismatch against Abuya.lock" };
  }
  for (let i = 0; i < expected.packages.length; i++) {
    if (expected.packages[i].checksumSha256 !== lock.packages[i].checksumSha256) {
      return {
        valid: false,
        reason: `Checksum mismatch for package '${expected.packages[i].name}'`,
      };
    }
  }
  return { valid: true };
}

export interface ProjectBuildArtifact {
  ok: boolean;
  manifest: AbuyaManifest;
  lockfile: AbuyaLockfile;
  sourceSha256: string;
  pipeline: AbuyaPipelineResult;
}

export interface IncrementalFileCacheEntry {
  fileHash: string;
  timestamp: number;
  pipeline: AbuyaPipelineResult;
}

const compilationCache = new Map<string, IncrementalFileCacheEntry>();

export function getIncrementalCompilationCacheStats(): { size: number; keys: string[] } {
  return {
    size: compilationCache.size,
    keys: Array.from(compilationCache.keys()),
  };
}

export function clearIncrementalCompilationCache(): void {
  compilationCache.clear();
}

export function buildIncrementalAbuyaProject(
  files: Record<string, string>,
  entryFile: string,
  manifestSource: string,
  existingLock?: AbuyaLockfile,
): ProjectBuildArtifact & { fromCache: boolean } {
  const manifest = parseAbuyaToml(manifestSource);
  const lockfile = generateAbuyaLockfile(manifest);
  if (existingLock) {
    const check = verifyAbuyaLockfile(manifest, existingLock);
    if (!check.valid) {
      throw new Error(check.reason);
    }
  }

  const fileHashes: Record<string, string> = {};
  let compositeHashInput = "";
  const sortedFileNames = Object.keys(files).sort();
  for (const fname of sortedFileNames) {
    const content = files[fname] ?? "";
    const h = crypto.createHash("sha256").update(content, "utf8").digest("hex");
    fileHashes[fname] = h;
    compositeHashInput += `${fname}:${h};`;
  }
  const projectHash = crypto.createHash("sha256").update(compositeHashInput, "utf8").digest("hex");

  const cached = compilationCache.get(projectHash);
  if (cached && cached.fileHash === projectHash) {
    return {
      ok: cached.pipeline.ok,
      manifest,
      lockfile,
      sourceSha256: projectHash,
      pipeline: cached.pipeline,
      fromCache: true,
    };
  }

  const entrySource = files[entryFile] ?? Object.values(files)[0] ?? "";
  const pipeline = compileAndRunAbuya(entrySource, {
    target: "all",
    capabilities: manifest.capabilities.allowed,
    optimize: true,
  });

  const artifact: ProjectBuildArtifact = {
    ok: pipeline.ok,
    manifest,
    lockfile,
    sourceSha256: projectHash,
    pipeline,
  };

  compilationCache.set(projectHash, {
    fileHash: projectHash,
    timestamp: Date.now(),
    pipeline,
  });

  return {
    ...artifact,
    fromCache: false,
  };
}

export function buildAbuyaProject(
  manifestSource: string,
  entrySource: string,
  existingLock?: AbuyaLockfile,
): ProjectBuildArtifact {
  return buildIncrementalAbuyaProject({ "src/main.aby": entrySource }, "src/main.aby", manifestSource, existingLock);
}
