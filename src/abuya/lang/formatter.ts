/**
 * Deterministic ABUYA (.aby) source formatter.
 * Normalizes identifiers/keywords to NFC while preserving string literal bytes and comments.
 */
export function formatAbuya(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let indent = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (out.length > 0 && out[out.length - 1] !== "") {
        out.push("");
      }
      continue;
    }

    // Separate trailing line comment safely outside quotes
    const { code, comment } = splitTrailingComment(trimmed);
    const cleanCode = code ? formatCodeFragment(code) : "";

    // Dedent if line opens with closing brace
    if (cleanCode.startsWith("}")) {
      indent = Math.max(0, indent - 1);
    }

    const prefix = "    ".repeat(indent);
    const combined =
      cleanCode && comment
        ? `${prefix}${cleanCode} ${comment}`
        : cleanCode
          ? `${prefix}${cleanCode}`
          : `${prefix}${comment}`;
    out.push(combined);

    // Adjust indent for braces on this line (accounting for leading '}')
    if (cleanCode) {
      const openCount = countBraces(cleanCode, "{");
      const closeCount = countBraces(cleanCode, "}");
      const leadingClose = cleanCode.startsWith("}") ? 1 : 0;
      indent = Math.max(0, indent + openCount - (closeCount - leadingClose));
    }
  }

  while (out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }
  return out.join("\n") + "\n";
}

function splitTrailingComment(line: string): { code: string; comment: string } {
  let inStr = false;
  let escape = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "/" && line[i + 1] === "/") {
      return {
        code: line.slice(0, i).trim(),
        comment: line.slice(i).trim(),
      };
    }
    if (ch === "#") {
      return {
        code: line.slice(0, i).trim(),
        comment: line.slice(i).trim(),
      };
    }
  }
  return { code: line, comment: "" };
}

function countBraces(code: string, brace: "{" | "}"): number {
  let count = 0;
  let inStr = false;
  let escape = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === brace) count += 1;
  }
  return count;
}

function formatCodeFragment(code: string): string {
  // Preserve string literals untouched while normalizing whitespace around operators
  const parts: string[] = [];
  let i = 0;
  while (i < code.length) {
    if (code[i] === '"') {
      let j = i + 1;
      let esc = false;
      while (j < code.length) {
        if (esc) esc = false;
        else if (code[j] === "\\") esc = true;
        else if (code[j] === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      parts.push(code.slice(i, j));
      i = j;
    } else {
      let j = i;
      while (j < code.length && code[j] !== '"') j += 1;
      let seg = code.slice(i, j).normalize("NFC");
      seg = seg.replace(/\s+/g, " ").trim();
      // Tighten ownership prefix markers before identifiers: '^ x' -> '^x', '&! x' -> '&!x'
      seg = seg.replace(/(&!|\^|&)\s+([A-Za-z_\u00C0-\u024F])/g, "$1$2");
      // Normalize spacing around arrows, pipes, and assignment
      seg = seg.replace(/\s*(->|=>|\|>|==|!=|<=|>=|\+=|-=|\*=|\/=)\s*/g, " $1 ");
      seg = seg.replace(/\s*:\s*/g, ": ");
      seg = seg.replace(/\s*,\s*/g, ", ");
      seg = seg.replace(/\s*;\s*/g, ";");
      seg = seg.replace(/\s*\{\s*/g, " { ");
      seg = seg.replace(/\s*\}\s*/g, " }");
      seg = seg.replace(/!\s+\{\s*([^}]*)\s*\}/g, (_m, inner: string) => {
        const cleaned = inner
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .join(", ");
        return `!{${cleaned}}`;
      });
      seg = seg.replace(/\s+/g, " ").trim();
      // Keep '} to {' and '} to_ka' crisp
      seg = seg.replace(/\}\s*to\s*\{/g, "} to {");
      seg = seg.replace(/\}\s*to_ka\s+/g, "} to_ka ");
      // Avoid trailing space on standalone '{'
      seg = seg.replace(/\{\s+$/g, "{");
      parts.push(seg);
      i = j;
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
