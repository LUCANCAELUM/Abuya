import keywordMap from "./keyword_map.json";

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
  dholuoSeverity?: string;
  dholuoTitle?: string;
  dholuoMessage?: string;
  dholuoHint?: string;
}

export type DiagnosticKeywordMap = typeof keywordMap;
export { keywordMap };

/**
 * Returns authentic Dholuo equivalent for an English programming keyword/concept.
 */
export function getDholuoKeyword(englishWord: string): string | undefined {
  const norm = englishWord.toLowerCase().trim();
  const direct = (keywordMap.diagnostics.keywords as Record<string, string>)[norm];
  if (direct) return direct;
  return (keywordMap.diagnostics.keywords as Record<string, string>)[englishWord.trim()];
}

/**
 * Returns authentic Dholuo translation for diagnostic severities.
 */
export function getDholuoSeverity(severity: "error" | "warning" | "info"): string {
  const sevInfo = keywordMap.diagnostics.severities[severity];
  return sevInfo?.dholuo ?? (severity === "warning" ? "Siem" : severity === "info" ? "Ng'eyo" : "Ketho");
}

/**
 * Returns authentic Dholuo title for a diagnostic error code.
 */
export function getDholuoCodeTitle(code: string): string {
  const kind = (keywordMap.diagnostics.kinds as Record<string, { dholuo: string }>)[code];
  if (kind) return kind.dholuo;
  if (code.startsWith("E_")) return `Ketho [${code}]`;
  if (code.startsWith("W_")) return `Siem [${code}]`;
  return code;
}

/**
 * Translates a diagnostic message into authentic Dholuo using keyword_map.json.
 */
export function translateDiagnosticMessage(message: string, code?: string): string {
  if (!message) return "";

  // Special high-fidelity translation for E_PURE_DHOLUO
  if (code === "E_PURE_DHOLUO" || message.includes("English vocabulary") || message.includes("strictly forbidden")) {
    const quotedMatch = /['"`]([a-zA-Z0-9_]+)['"`]/.exec(message);
    if (quotedMatch) {
      const engWord = quotedMatch[1];
      const dholuoWord = getDholuoKeyword(engWord);
      if (dholuoWord) {
        return `Ketho [E_PURE_DHOLUO]: Wach '${engWord}' ok oyie e chik Abuya. Tii gi wach mar Dholuo '${dholuoWord}' kar mano.`;
      }
    }
    return "Ketho [E_PURE_DHOLUO]: Wach mar Dholuo ma ok oyie ok nyal tiyo e chenro mar Abuya. Tii gi weche mag Dholuo kende.";
  }

  let translated = message;

  // Replace recognized English diagnostic phrases
  for (const [eng, dholuo] of Object.entries(keywordMap.diagnostics.phrases)) {
    if (translated.includes(eng)) {
      translated = translated.replaceAll(eng, dholuo);
    }
  }

  // Replace quoted English keywords with Dholuo equivalents
  translated = translated.replace(/['"`]([a-zA-Z_][a-zA-Z0-9_]*)['"`]/g, (match, word: string) => {
    const dholuoWord = getDholuoKeyword(word);
    return dholuoWord ? `'${dholuoWord}' (kuom '${word}')` : match;
  });

  return translated;
}

/**
 * Translates diagnostic hint into authentic Dholuo.
 */
export function translateDiagnosticHint(hint?: string): string {
  if (!hint) return "";
  let out = hint;
  for (const [eng, dholuo] of Object.entries(keywordMap.diagnostics.phrases)) {
    if (out.includes(eng)) {
      out = out.replaceAll(eng, dholuo);
    }
  }
  out = out.replace(/['"`]([a-zA-Z_][a-zA-Z0-9_]*)['"`]/g, (match, word: string) => {
    const dholuo = getDholuoKeyword(word);
    return dholuo ? `'${dholuo}'` : match;
  });
  return out;
}

/**
 * Translates UI placeholders or notifications with optional interpolation.
 */
export function tUi(key: string, vars?: Record<string, string | number>): string {
  const notifs = keywordMap.ui.notifications as Record<string, string>;
  const actions = keywordMap.ui.actions as Record<string, string>;
  const panels = keywordMap.ui.panels as Record<string, string>;
  const categories = keywordMap.ui.categories as Record<string, string>;

  let tmpl = notifs[key] ?? actions[key] ?? panels[key] ?? categories[key] ?? key;

  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      tmpl = tmpl.replaceAll(`{${k}}`, String(v));
    }
  }
  return tmpl;
}

/**
 * Returns translated command palette entry from keyword_map.json.
 */
export function getCommandTranslation(
  cmdId: string,
  fallbackTitle: string,
  fallbackCategory = "Abuya",
): { title: string; category: string; description?: string } {
  const cmd = (keywordMap.ui.commands as Record<string, { title: string; category: string; description?: string }>)[cmdId];
  if (cmd) {
    return {
      title: cmd.title,
      category: (keywordMap.ui.categories as Record<string, string>)[cmd.category] ?? cmd.category,
      description: cmd.description,
    };
  }
  return { title: fallbackTitle, category: fallbackCategory };
}

/**
 * Parses both `.aby` compiler output:
 *   examples/demo.aby:12:5 [E_PURE_DHOLUO] English vocabulary 'let' is strictly forbidden...
 * and `.abu` AbuyaError.render() output:
 *   error[SyntaxError]: message
 *     --> main.abu:4:9
 *     = hint: ...
 *
 * Automatically enriches all parsed diagnostics with Dholuo terminology translations.
 */
export function parseCompilerStderr(stderr: string, defaultFile = "main.aby"): ParsedDiagnostic[] {
  const diagnostics: ParsedDiagnostic[] = [];
  if (!stderr.trim()) return diagnostics;

  const lines = stderr.split(/\r?\n/);
  const abyRegex = /^(.+?):(\d+):(\d+)\s+\[([A-Z0-9_]+)\]\s+(.+)$/;
  const abuHeaderRegex = /^(error|warning|ketho|siem|info)\[([^\]]+)\]:\s*(.+)$/i;
  const abuLocRegex = /^\s*-->\s+(.+?):(\d+):(\d+)\s*$/;
  const abuHintRegex = /^\s*=\s*(?:hint|paro):\s*(.+)$/i;

  let pendingAbu: {
    severity: "error" | "warning" | "info";
    code: string;
    message: string;
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const abyMatch = abyRegex.exec(raw.trim());
    if (abyMatch) {
      const [, file, lineStr, colStr, code, message] = abyMatch;
      const severity: "error" | "warning" = code.startsWith("W_") ? "warning" : "error";
      diagnostics.push({
        id: `cli:${file}:${lineStr}:${colStr}:${code}:${i}`,
        file: file || defaultFile,
        line: Math.max(1, Number(lineStr) || 1),
        col: Math.max(1, Number(colStr) || 1),
        code,
        severity,
        message,
        source: "cli",
        dholuoSeverity: getDholuoSeverity(severity),
        dholuoTitle: getDholuoCodeTitle(code),
        dholuoMessage: translateDiagnosticMessage(message, code),
      });
      pendingAbu = null;
      continue;
    }

    const headerMatch = abuHeaderRegex.exec(raw);
    if (headerMatch) {
      const [, sevRaw, kind, message] = headerMatch;
      const s = sevRaw.toLowerCase();
      const severity: "error" | "warning" | "info" =
        s === "warning" || s === "siem" ? "warning" : s === "info" ? "info" : "error";
      pendingAbu = {
        severity,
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
          dholuoSeverity: getDholuoSeverity(pendingAbu.severity),
          dholuoTitle: getDholuoCodeTitle(pendingAbu.code),
          dholuoMessage: translateDiagnosticMessage(pendingAbu.message, pendingAbu.code),
        });
        pendingAbu = null;
        continue;
      }
    }

    const hintMatch = abuHintRegex.exec(raw);
    if (hintMatch && diagnostics.length > 0) {
      const hint = hintMatch[1];
      const targetDiag = diagnostics[diagnostics.length - 1];
      targetDiag.hint = hint;
      targetDiag.dholuoHint = translateDiagnosticHint(hint);
    }
  }

  return diagnostics;
}
