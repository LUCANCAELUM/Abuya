export interface AbuyaDocumentSymbol {
  name: string;
  kind: "function" | "type" | "variable";
  detail: string;
  line: number;
  col: number;
}

export interface FlatWorkspaceFile {
  name: string;
  path: string;
}

export interface WorkspaceNodeLike {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: WorkspaceNodeLike[];
}

export function extractAbuyaSymbols(source: string): AbuyaDocumentSymbol[] {
  const symbols: AbuyaDocumentSymbol[] = [];
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("#")) continue;

    const fnMatch = /^(?:tich_machiegni\s+)?tich\s+([A-Za-z_\p{L}][A-Za-z0-9_\p{L}\p{M}]*)\s*\(([^)]*)\)/u.exec(trimmed);
    if (fnMatch) {
      symbols.push({
        name: fnMatch[1],
        kind: "function",
        detail: `tich ${fnMatch[1]}(${fnMatch[2].trim()})`,
        line: i + 1,
        col: raw.indexOf(fnMatch[1]) + 1,
      });
      continue;
    }

    const typeMatch = /^(?:kido_gik|kido|chik_tich)\s+([A-Za-z_\p{L}][A-Za-z0-9_\p{L}\p{M}]*)/u.exec(trimmed);
    if (typeMatch) {
      symbols.push({
        name: typeMatch[1],
        kind: "type",
        detail: trimmed.split("{")[0].trim(),
        line: i + 1,
        col: raw.indexOf(typeMatch[1]) + 1,
      });
      continue;
    }

    const indent = raw.length - raw.trimStart().length;
    if (indent <= 4) {
      const varMatch = /^(?:chwech|ket|chik)\s+(?:[\^&!]+)?([A-Za-z_\p{L}][A-Za-z0-9_\p{L}\p{M}]*)(?:\s*:\s*([^=]+))?/u.exec(trimmed);
      if (varMatch) {
        symbols.push({
          name: varMatch[1],
          kind: "variable",
          detail: varMatch[2] ? varMatch[2].trim() : "binding",
          line: i + 1,
          col: raw.indexOf(varMatch[1]) + 1,
        });
      }
    }
  }

  return symbols;
}

export function findEnclosingSymbol(
  symbols: AbuyaDocumentSymbol[],
  line: number,
): AbuyaDocumentSymbol | null {
  let best: AbuyaDocumentSymbol | null = null;
  for (const s of symbols) {
    if (s.line <= line && (s.kind === "function" || s.kind === "type")) {
      best = s;
    }
  }
  return best;
}

export function flattenWorkspaceFiles(nodes: WorkspaceNodeLike[]): FlatWorkspaceFile[] {
  const out: FlatWorkspaceFile[] = [];
  const walk = (list: WorkspaceNodeLike[]) => {
    for (const n of list) {
      if (n.type === "file") {
        out.push({ name: n.name, path: n.path });
      } else if (n.children) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

export type DesktopOsId = "windows" | "macos" | "linux";

export interface DetectedDesktopOs {
  osId: DesktopOsId;
  osName: string;
  arch: string;
  bundleLabel: string;
  installHint: string;
  confidence: "userAgentData" | "userAgent" | "fallback";
}

export interface OsDetectionInput {
  userAgentDataPlatform?: string;
  userAgentDataArch?: string;
  platform?: string;
  userAgent?: string;
}

export function detectDesktopOs(input?: OsDetectionInput): DetectedDesktopOs {
  const nav = typeof navigator !== "undefined" ? (navigator as unknown as {
    userAgent?: string;
    platform?: string;
    userAgentData?: { platform?: string; architecture?: string };
  }) : undefined;

  const uaDataPlat = (input?.userAgentDataPlatform ?? nav?.userAgentData?.platform ?? "").trim();
  const uaDataArch = (input?.userAgentDataArch ?? nav?.userAgentData?.architecture ?? "").trim();
  const plat = (input?.platform ?? nav?.platform ?? "").trim();
  const ua = (input?.userAgent ?? nav?.userAgent ?? "").trim();

  const combined = `${uaDataPlat} ${plat} ${ua}`.toLowerCase();
  const confidence: DetectedDesktopOs["confidence"] = uaDataPlat
    ? "userAgentData"
    : (plat || ua)
      ? "userAgent"
      : "fallback";

  let osId: DesktopOsId = "linux";
  if (/win|windows|win32|win64|wow64/.test(combined)) {
    osId = "windows";
  } else if (/mac|darwin|macintel|macppc|mac68k|iphone|ipad|ipod/.test(combined)) {
    osId = "macos";
  } else if (/linux|x11|ubuntu|debian|fedora|arch|cros|android/.test(combined)) {
    osId = "linux";
  }

  const archSource = `${uaDataArch} ${plat} ${ua}`.toLowerCase();
  let arch = "x64";
  if (/arm64|aarch64|apple silicon/.test(archSource)) {
    arch = "arm64";
  } else if (osId === "macos") {
    arch = "Universal (arm64 / x64)";
  } else if (/i686|i386|x86(?!_64|64)/.test(archSource) && !/win64|wow64|x64|x86_64|amd64/.test(archSource)) {
    arch = "x86";
  }

  if (osId === "windows") {
    return {
      osId,
      osName: "Windows",
      arch,
      bundleLabel: `Windows (${arch} Portable Bundle + C99 Runtime)`,
      installHint: "Extract ZIP and run install-windows.bat",
      confidence,
    };
  }
  if (osId === "macos") {
    return {
      osId,
      osName: "macOS",
      arch,
      bundleLabel: `macOS (${arch} Bundle + C99 Runtime)`,
      installHint: "Extract ZIP and run install-macos.command",
      confidence,
    };
  }
  return {
    osId: "linux",
    osName: "Linux",
    arch,
    bundleLabel: `Linux (${arch} AppImage / CLI Bundle + C99 Runtime)`,
    installHint: "Extract ZIP and run bash install-linux.sh",
    confidence,
  };
}

