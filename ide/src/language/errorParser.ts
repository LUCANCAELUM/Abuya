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
  quickFix?: {
    title: string;
    targetIdentifier: string;
    replacement: string;
    description: string;
  };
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
 * Normalizes identifier to camelCase according to Dholuo native style conventions (e.g. snake_case or PascalCase -> camelCase).
 */
export function suggestDholuoCamelCase(identifier: string): string {
  const trimmed = identifier.trim();
  if (!trimmed) return trimmed;

  // If already camelCase or single word, ensure lowercase start
  // Split by underscore, hyphen, or uppercase boundaries
  const parts = trimmed
    .replace(/[-_]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length <= 1) {
    return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
  }

  return parts
    .map((p, idx) => {
      const lower = p.toLowerCase();
      if (idx === 0) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");
}

/**
 * Checks if an identifier adheres to Dholuo native camelCase naming conventions.
 */
export function checkDholuoNamingConvention(identifier: string): { valid: boolean; suggested: string; reason: string } {
  if (!identifier || identifier.length === 0) {
    return { valid: true, suggested: identifier, reason: "" };
  }

  // Check if identifier has snake_case (e.g. my_var) or PascalCase (e.g. MyVar)
  const hasSnake = identifier.includes("_");
  const startsWithUpper = /^[A-Z]/.test(identifier);
  const hasHyphen = identifier.includes("-");

  if (hasSnake || hasHyphen || startsWithUpper) {
    const suggested = suggestDholuoCamelCase(identifier);
    const reason = hasSnake
      ? "Ndiko mar Dholuo nyalo kwayo kido mar camelCase (kalo_nyango -> kaloNyango)"
      : startsWithUpper
        ? "Nying' mar kido/tich nyalo chakore gi ndiko matin (camelCase)"
        : "Tii gi kido mar camelCase kar ndiko mar hyphen";
    return { valid: false, suggested, reason };
  }

  return { valid: true, suggested: identifier, reason: "" };
}

/**
 * Translates a diagnostic message into authentic Dholuo using keyword_map.json.
 */
export function translateDiagnosticMessage(message: string, code?: string): string {
  if (!message) return "";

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

  for (const [eng, dholuo] of Object.entries(keywordMap.diagnostics.phrases)) {
    if (translated.includes(eng)) {
      translated = translated.replaceAll(eng, dholuo);
    }
  }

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
 * Parses both `.aby` compiler output and `.abu` AbuyaError.render() output,
 * enriching all diagnostics with Dholuo terminology translations and naming convention quick-fixes.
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

  let pendingLoc: { file: string; line: number; col: number } | null = null;
  let pendingHint: string | undefined = undefined;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const abyMatch = abyRegex.exec(raw.trim());
    if (abyMatch) {
      const [, file, lineStr, colStr, code, message] = abyMatch;
      const severity: "error" | "warning" = code.startsWith("W_") ? "warning" : "error";
      
      // Check for identifier naming convention suggestions in message or identifier extraction
      let quickFix: ParsedDiagnostic["quickFix"] = undefined;
      const identMatch = /['"`]([a-zA-Z_][a-zA-Z0-9_]*(?:_[a-zA-Z0-9_]+)+|[A-Z][a-zA-Z0-9_]*)['"`]/.exec(message);
      if (identMatch) {
        const ident = identMatch[1];
        const check = checkDholuoNamingConvention(ident);
        if (!check.valid) {
          quickFix = {
            title: `Loko nying' '${ident}' kod '${check.suggested}' (camelCase)`,
            targetIdentifier: ident,
            replacement: check.suggested,
            description: check.reason,
          };
        }
      }

      diagnostics.push({
        id: `cli:${file}:${lineStr}:${colStr}:${code}:${i}`,
        file: file || defaultFile,
        line: Math.max(1, Number(lineStr) || 1),
        col: Math.max(1, Number(colStr) || 1),
        code,
        severity,
        message,
        source: "compiler",
        dholuoSeverity: getDholuoSeverity(severity),
        dholuoTitle: getDholuoCodeTitle(code),
        dholuoMessage: translateDiagnosticMessage(message, code),
        dholuoHint: quickFix ? `Paro mar ndiko: ${quickFix.description}` : undefined,
        quickFix,
      });
      continue;
    }

    const abuHead = abuHeaderRegex.exec(raw.trim());
    if (abuHead) {
      if (pendingAbu && pendingLoc) {
        let quickFix: ParsedDiagnostic["quickFix"] = undefined;
        const identMatch = /['"`]([a-zA-Z_][a-zA-Z0-9_]*(?:_[a-zA-Z0-9_]+)+|[A-Z][a-zA-Z0-9_]*)['"`]/.exec(pendingAbu.message);
        if (identMatch) {
          const ident = identMatch[1];
          const check = checkDholuoNamingConvention(ident);
          if (!check.valid) {
            quickFix = {
              title: `Loko nying' '${ident}' kod '${check.suggested}' (camelCase)`,
              targetIdentifier: ident,
              replacement: check.suggested,
              description: check.reason,
            };
          }
        }

        diagnostics.push({
          id: `abu:${pendingLoc.file}:${pendingLoc.line}:${pendingLoc.col}:${pendingAbu.code}:${i}`,
          file: pendingLoc.file,
          line: pendingLoc.line,
          col: pendingLoc.col,
          code: pendingAbu.code,
          severity: pendingAbu.severity === "error" ? "error" : "warning",
          message: pendingAbu.message,
          hint: pendingHint,
          source: "compiler",
          dholuoSeverity: getDholuoSeverity(pendingAbu.severity === "error" ? "error" : pendingAbu.severity === "warning" ? "warning" : "info"),
          dholuoTitle: getDholuoCodeTitle(pendingAbu.code),
          dholuoMessage: translateDiagnosticMessage(pendingAbu.message, pendingAbu.code),
          dholuoHint: pendingHint ? translateDiagnosticHint(pendingHint) : quickFix ? `Paro mar ndiko: ${quickFix.description}` : undefined,
          quickFix,
        });
      }
      const sevStr = abuHead[1].toLowerCase();
      const sev: "error" | "warning" | "info" = sevStr.includes("warn") || sevStr.includes("siem") ? "warning" : "error";
      pendingAbu = {
        severity: sev,
        code: abuHead[2].trim(),
        message: abuHead[3].trim(),
      };
      pendingLoc = null;
      pendingHint = undefined;
      continue;
    }

    const abuLoc = abuLocRegex.exec(raw);
    if (abuLoc && pendingAbu) {
      pendingLoc = {
        file: abuLoc[1].trim() || defaultFile,
        line: Math.max(1, Number(abuLoc[2]) || 1),
        col: Math.max(1, Number(abuLoc[3]) || 1),
      };
      continue;
    }

    const abuHint = abuHintRegex.exec(raw);
    if (abuHint && pendingAbu) {
      pendingHint = abuHint[1].trim();
    }
  }

  if (pendingAbu && pendingLoc) {
    let quickFix: ParsedDiagnostic["quickFix"] = undefined;
    const identMatch = /['"`]([a-zA-Z_][a-zA-Z0-9_]*(?:_[a-zA-Z0-9_]+)+|[A-Z][a-zA-Z0-9_]*)['"`]/.exec(pendingAbu.message);
    if (identMatch) {
      const ident = identMatch[1];
      const check = checkDholuoNamingConvention(ident);
      if (!check.valid) {
        quickFix = {
          title: `Loko nying' '${ident}' kod '${check.suggested}' (camelCase)`,
          targetIdentifier: ident,
          replacement: check.suggested,
          description: check.reason,
        };
      }
    }

    diagnostics.push({
      id: `abu:${pendingLoc.file}:${pendingLoc.line}:${pendingLoc.col}:${pendingAbu.code}:end`,
      file: pendingLoc.file,
      line: pendingLoc.line,
      col: pendingLoc.col,
      code: pendingAbu.code,
      severity: pendingAbu.severity === "error" ? "error" : "warning",
      message: pendingAbu.message,
      hint: pendingHint,
      source: "compiler",
      dholuoSeverity: getDholuoSeverity(pendingAbu.severity === "error" ? "error" : "warning"),
      dholuoTitle: getDholuoCodeTitle(pendingAbu.code),
      dholuoMessage: translateDiagnosticMessage(pendingAbu.message, pendingAbu.code),
      dholuoHint: pendingHint ? translateDiagnosticHint(pendingHint) : quickFix ? `Paro mar ndiko: ${quickFix.description}` : undefined,
      quickFix,
    });
  }

  return diagnostics;
}
