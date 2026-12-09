import keywordMap from "./keyword_map.json" with { type: "json" };

export interface ParsedCompilerDiagnostic {
  file: string;
  line: number;
  col: number;
  code: string;
  severity: "error" | "warning";
  dholuoSeverity: "Ketho" | "Siem";
  dholuoTitle: string;
  message: string;
  dholuoMessage: string;
  hint?: string;
}

const CODE_TITLES: Record<string, string> = {
  E_PURE_DHOLUO: "Chik mar Dholuo Lilo",
  E_PARSE: "Ketho mar Chan",
  E_PARSE_IDENT: "Nying' Ok Oyudore",
  E_USE_AFTER_MOVE: "Ti gi Gik Mosekalo",
  E_CONFLICT_BORROW: "Ketho mar Konyo",
  E_EFFECT_CALL: "Chik mar Teko",
};

export function getDholuoKeyword(englishWord: string): string {
  const kw = (keywordMap.diagnostics.keywords as Record<string, string>)[englishWord];
  return kw ?? englishWord;
}

export function getCommandTranslation(
  commandId: string,
  fallbackTitle: string,
  fallbackCategory: string,
): { title: string; category: string } {
  const commands = keywordMap.ui.commands as Record<string, { title: string; category: string } | undefined>;
  return commands[commandId] ?? { title: fallbackTitle, category: fallbackCategory };
}

export function tUi(key: string, params: Record<string, string | number> = {}): string {
  const notifications = keywordMap.ui.notifications as Record<string, string | undefined>;
  let template = notifications[key] ?? key;
  for (const [k, v] of Object.entries(params)) {
    template = template.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
  }
  return template;
}

export function parseCompilerStderr(stderr: string): ParsedCompilerDiagnostic[] {
  const lines = stderr.split(/\r?\n/);
  const diags: ParsedCompilerDiagnostic[] = [];
  const diagRe = /^([^:\s]+):(\d+):(\d+)\s+\[([^\]]+)\]\s+(.+)$/;

  for (let i = 0; i < lines.length; i++) {
    const m = diagRe.exec(lines[i].trim());
    if (!m) continue;
    const [, file, lineStr, colStr, code, message] = m;
    let hint: string | undefined;
    if (i + 1 < lines.length && lines[i + 1].trim().startsWith("= hint:")) {
      hint = lines[i + 1].trim().replace(/^=\s*hint:\s*/, "");
    }
    const isWarn = code.startsWith("W_");
    let dholuoMessage = message;
    if (code === "E_PURE_DHOLUO") {
      const engMatch = /'([^']+)'/.exec(message);
      const engWord = engMatch?.[1] ?? "english";
      const luoWord = getDholuoKeyword(engWord);
      dholuoMessage = `Wach '${engWord}' ok oyie e chik Abuya. Ti gi wach Dholuo '${luoWord}' kar mano.`;
    }
    diags.push({
      file,
      line: Number(lineStr),
      col: Number(colStr),
      code,
      severity: isWarn ? "warning" : "error",
      dholuoSeverity: isWarn ? "Siem" : "Ketho",
      dholuoTitle: CODE_TITLES[code] ?? (isWarn ? "Siem mar Chenro" : "Ketho mar Chenro"),
      message,
      dholuoMessage,
      hint,
    });
  }
  return diags;
}
