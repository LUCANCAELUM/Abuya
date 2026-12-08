export interface ParsedDiagnostic {
  id: string;
  file: string;
  line: number;
  col: number;
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  hint?: string;
  source: "compiler" | "cli" | "plugin";
}

/**
 * Parses both `.aby` compiler output:
 *   examples/demo.aby:12:5 [E_PURE_DHOLUO] English vocabulary 'let' is strictly forbidden...
 * and `.abu` AbuyaError.render() output:
 *   error[SyntaxError]: message
 *     --> main.abu:4:9
 *     = hint: ...
 */
export function parseCompilerStderr(stderr: string, defaultFile = "main.aby"): ParsedDiagnostic[] {
  const diagnostics: ParsedDiagnostic[] = [];
  if (!stderr.trim()) return diagnostics;

  const lines = stderr.split(/\r?\n/);
  const abyRegex = /^(.+?):(\d+):(\d+)\s+\[([A-Z0-9_]+)\]\s+(.+)$/;
  const abuHeaderRegex = /^(error|warning|ketho|siem)\[([^\]]+)\]:\s*(.+)$/i;
  const abuLocRegex = /^\s*-->\s+(.+?):(\d+):(\d+)\s*$/;
  const abuHintRegex = /^\s*=\s*(?:hint|paro):\s*(.+)$/i;

  let pendingAbu: {
    severity: "error" | "warning";
    code: string;
    message: string;
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const abyMatch = abyRegex.exec(raw.trim());
    if (abyMatch) {
      const [, file, lineStr, colStr, code, message] = abyMatch;
      diagnostics.push({
        id: `cli:${file}:${lineStr}:${colStr}:${code}:${i}`,
        file: file || defaultFile,
        line: Math.max(1, Number(lineStr) || 1),
        col: Math.max(1, Number(colStr) || 1),
        code,
        severity: code.startsWith("W_") ? "warning" : "error",
        message,
        source: "cli",
      });
      pendingAbu = null;
      continue;
    }

    const headerMatch = abuHeaderRegex.exec(raw);
    if (headerMatch) {
      const [, sevRaw, kind, message] = headerMatch;
      const isWarn = sevRaw.toLowerCase() === "warning" || sevRaw.toLowerCase() === "siem";
      pendingAbu = {
        severity: isWarn ? "warning" : "error",
        code: kind,
        message,
      };
      continue;
    }

    if (pendingAbu) {
      const locMatch = abuLocRegex.exec(raw);
      if (locMatch) {
        const [, file, lineStr, colStr] = locMatch;
        diagnostics.push({
          id: `abu:${file}:${lineStr}:${colStr}:${pendingAbu.code}:${i}`,
          file: file === "<stdin>" ? defaultFile : file,
          line: Math.max(1, Number(lineStr) || 1),
          col: Math.max(1, Number(colStr) || 1),
          code: pendingAbu.code,
          severity: pendingAbu.severity,
          message: pendingAbu.message,
          source: "cli",
        });
        pendingAbu = null;
        continue;
      }
    }

    const hintMatch = abuHintRegex.exec(raw);
    if (hintMatch && diagnostics.length > 0) {
      diagnostics[diagnostics.length - 1].hint = hintMatch[1];
    }
  }

  return diagnostics;
}
