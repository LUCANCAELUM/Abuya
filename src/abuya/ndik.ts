import { ENGLISH_ALIAS_SUGGESTIONS, AbuyaError } from "./errors.js";
import { tokenizeAbuya } from "./lang/lexer.js";
import { compileAndRunAbuya } from "./lang/pkg.js";
import { tokenize } from "./lexer.js";
import { parse } from "./parser.js";
import { Analyzer } from "./semantic.js";

export interface NdikFinding {
  line: number;
  col: number;
  severity: "ketho" | "siem";
  code: string;
  message: string;
  suggestion: string;
  replacement?: string;
}

export interface NdikReport {
  ok: boolean;
  findings: NdikFinding[];
  errors: number;
  warnings: number;
}

const LEGACY_PENDING_MAP: Record<string, string> = {
  PENDING_FINALLY: "gikone",
  PENDING_MATCH: "pimo",
  PENDING_CASE: "kaka_ni",
  PENDING_CLASS: "kido_gik",
  PENDING_INTERFACE: "chik_tich",
  PENDING_SET: "kanyakla",
  PENDING_SPAWN: "cwako_tich",
  PENDING_JOIN: "riwo_tich",
  PENDING_CHAN: "yo_oro",
  PENDING_SEND: "or_e_yo",
  PENDING_RECV: "yud_e_yo",
  PENDING_CLOSE: "lor_yo",
  PENDING_IMPLEMENTS: "luwo_chik_mar",
};

const ENGLISH_ONLY_WORD_RE = /\b(let|var|const|print|console|if|else|elif|while|for|def|func|function|fn|return|true|True|false|False|null|None|nil|break|continue|try|catch|except|finally|throw|raise|import|class|interface|match|switch|case|len|length|push|append|range|keys|has|async|await|spawn|join|chan|send|recv|close|implements)\b/g;

function stripStringsAndComments(line: string): string {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inStr) {
      if (esc) {
        esc = false;
        out += " ";
        continue;
      }
      if (ch === "\\") {
        esc = true;
        out += " ";
        continue;
      }
      if (ch === '"') {
        inStr = false;
        out += '"';
        continue;
      }
      out += " ";
      continue;
    }
    if (ch === "#") break;
    if (ch === '"') {
      inStr = true;
      out += '"';
      continue;
    }
    out += ch;
  }
  return out;
}

function looksLikeAbySource(src: string): boolean {
  return (
    /\btich\s+[A-Za-z_][\w]*\s*\([^)]*\)[^{]*\{/.test(src) ||
    /\!\{[a-z,\s]+\}/.test(src) ||
    /^\s*\/\/\s/m.test(src)
  );
}

function lintAbyDholuo(src: string): NdikReport {
  const findings: NdikFinding[] = [];
  const lexRes = tokenizeAbuya(src);
  for (const e of lexRes.errors) {
    findings.push({
      line: e.span.line,
      col: e.span.col,
      severity: "ketho",
      code: e.code || "NDK_ABY_LEX",
      message: e.message,
      suggestion: "Ti gi weche Dholuo kaluwore gi chik Abuya.",
    });
  }

  const compiled = compileAndRunAbuya(src, { target: "vm", trace: false });
  for (const e of compiled.parseErrors) {
    findings.push({
      line: e.span.line,
      col: e.span.col,
      severity: "ketho",
      code: e.code || "NDK_ABY_PARSE",
      message: e.message,
      suggestion: "Non chik mar ndiko (.aby) e layn ni.",
    });
  }
  for (const e of compiled.semanticDiagnostics) {
    findings.push({
      line: e.span.line,
      col: e.span.col,
      severity: e.level === "warning" ? "siem" : "ketho",
      code: e.code || "NDK_ABY_SEMA",
      message: e.message,
      suggestion: e.hint ?? "Non chik mar Abuya (.aby) e layn ni.",
    });
  }

  const errors = findings.filter((f) => f.severity === "ketho").length;
  const warnings = findings.filter((f) => f.severity === "siem").length;
  return {
    ok: errors === 0,
    findings,
    errors,
    warnings,
  };
}

export function lintDholuo(src: string): NdikReport {
  if (looksLikeAbySource(src)) {
    return lintAbyDholuo(src);
  }
  const findings: NdikFinding[] = [];
  const lines = src.normalize("NFC").split("\n");

  for (let idx = 0; idx < lines.length; idx++) {
    const ln = idx + 1;
    const raw = lines[idx].replace(/\r$/, "");
    const leadMatch = /^[ \t]*/.exec(raw);
    const lead = leadMatch ? leadMatch[0] : "";

    if (lead.includes("\t")) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK001",
        message: "Thuolo mar 'tab' ok oyie e chak layn.",
        suggestion: "Ti gi thuolo 4 mag 'space' kar 'tab' e chak blok.",
        replacement: raw.replace(/^\t+/, (m) => "    ".repeat(m.length)),
      });
    } else if (lead.length > 0 && lead.length % 4 !== 0 && raw.trim().length > 0) {
      findings.push({
        line: ln,
        col: 1,
        severity: "siem",
        code: "NDK002",
        message: `Chano mar thuolo (${lead.length}) ok orombo gi chik mar Abuya (4, 8, 12...).`,
        suggestion: "Chano blok nyaka ti gi thuolo 4 e okang' ka okang'.",
      });
    }

    const codeOnly = stripStringsAndComments(raw);
    if (!codeOnly.trim()) continue;

    // Semicolon at end
    const semiIdx = codeOnly.indexOf(";");
    if (semiIdx >= 0) {
      findings.push({
        line: ln,
        col: semiIdx + 1,
        severity: "ketho",
        code: "NDK003",
        message: "Alama ';' ok ti e Abuya; layn manyien e ma pogo weche.",
        suggestion: "Gol ';' oko e gik layn.",
      });
    }

    // Single quotes outside double-quoted strings
    const singleIdx = codeOnly.indexOf("'");
    if (singleIdx >= 0) {
      findings.push({
        line: ln,
        col: singleIdx + 1,
        severity: "ketho",
        code: "NDK004",
        message: "Wach e Abuya tiyo gi alama mar \"...\" to ok '...'.",
        suggestion: "Lok '...' obed \"...\".",
      });
    }

    // C-style logical operators &&, ||, !
    const andIdx = codeOnly.indexOf("&&");
    if (andIdx >= 0) {
      findings.push({
        line: ln,
        col: andIdx + 1,
        severity: "ketho",
        code: "NDK005",
        message: "Alama '&&' ok ti e Abuya.",
        suggestion: "Ti gi wach Dholuo 'kod' kar '&&'.",
        replacement: "kod",
      });
    }
    const orIdx = codeOnly.indexOf("||");
    if (orIdx >= 0) {
      findings.push({
        line: ln,
        col: orIdx + 1,
        severity: "ketho",
        code: "NDK006",
        message: "Alama '||' ok ti e Abuya.",
        suggestion: "Ti gi wach Dholuo 'kata' kar '||'.",
        replacement: "kata",
      });
    }
    const bangMatch = /(?:^|[^!])!(?!=)/.exec(codeOnly);
    if (bangMatch) {
      const col = bangMatch.index + (bangMatch[0].startsWith("!") ? 1 : 2);
      findings.push({
        line: ln,
        col,
        severity: "ketho",
        code: "NDK007",
        message: "Alama '!' ok ti e Abuya.",
        suggestion: "Ti gi wach Dholuo 'ok' kar '!', kata '!=' ne pimo ma ok romre.",
        replacement: "ok",
      });
    }

    // Legacy identifier suggestions
    for (const [pending, dholuo] of Object.entries(LEGACY_PENDING_MAP)) {
      const rx = new RegExp(`\\b${pending}\\b`, "g");
      let m: RegExpExecArray | null;
      while ((m = rx.exec(codeOnly)) !== null) {
        findings.push({
          line: ln,
          col: m.index + 1,
          severity: "siem",
          code: "NDK010",
          message: `Wach machon '${pending}' ni e ndiko; wach Dholuo en '${dholuo}'.`,
          suggestion: `Lok '${pending}' obed wach Dholuo '${dholuo}'.`,
          replacement: dholuo,
        });
      }
    }

    // English / Python / JS / C++ keywords used as identifiers
    ENGLISH_ONLY_WORD_RE.lastIndex = 0;
    let wm: RegExpExecArray | null;
    while ((wm = ENGLISH_ONLY_WORD_RE.exec(codeOnly)) !== null) {
      const word = wm[1];
      const col = wm.index + 1;
      const before = codeOnly.slice(0, wm.index);
      const after = codeOnly.slice(wm.index + word.length);
      // Skip member accesses like `obj.keys` or `@test.assert` or parameter names after `(` / `,`
      if (/\.\s*$/.test(before)) continue;
      // Skip `test` / `self` or `init` or explicit variable assignment `let x` vs `x = ...`
      const trimmedBefore = before.trim();
      const isDeclTarget = /^(?:ket|chik)\s+$/.test(trimmedBefore);
      const isFuncDefName = /^tich\s+$/.test(trimmedBefore);
      const isClassDefName = /^kido_gik\s+$/.test(trimmedBefore);
      if (isDeclTarget || isFuncDefName || isClassDefName) continue;

      // Ignore `in` inside strings or if preceded by something unrelated unless `kuom x in xs`
      if (word === "in" && !/\bkuom\s+\w+\s+$/.test(before)) continue;

      // Check if it looks like keyword usage (start of line, or before `:`, `(`, identifier)
      const looksLikeStatementStart = trimmedBefore === "" || /^(?:to|tich_machiegni)\s*$/.test(trimmedBefore);
      const mapped = ENGLISH_ALIAS_SUGGESTIONS[word];
      if (mapped && (looksLikeStatementStart || /^(?:\s*[:(\w"]|\s*$)/.test(after) || word === "true" || word === "false" || word === "null" || word === "True" || word === "False" || word === "None" || word === "nil" || word === "in")) {
        findings.push({
          line: ln,
          col,
          severity: "siem",
          code: "NDK020",
          message: `Wach '${word}' en mar dhok machielo, ok mar Abuya.`,
          suggestion: `Ti gi wach Dholuo '${mapped}' kar '${word}' kaluwore gi chik Abuya.`,
          replacement: mapped,
        });
      }
    }

    // Structural Dholuo grammar checks
    if (/^\s*kuom\s+[A-Za-z_]\w*\s+/.test(codeOnly) && !/^\s*kuom\s+[A-Za-z_]\w*\s+e\b/.test(codeOnly)) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK030",
        message: "Luor mar 'kuom' dwaro wach 'e' bang' nying' gi luor.",
        suggestion: "Ndik kama: kuom gimoro e jolist:",
      });
    }
    if (/^\s*kendo\s+.+:\s*$/.test(codeOnly) && !/\bsa\s*:\s*$/.test(codeOnly)) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK031",
        message: "Luor mar 'kendo' nyaka rum gi 'sa:'.",
        suggestion: "Ndik kama: kendo 5 sa:",
      });
    }
    if (/^\s*kel\s+"[^"]+"\s*/.test(codeOnly) && !/\bkaka\s+[A-Za-z_]\w*/.test(codeOnly)) {
      findings.push({
        line: ln,
        col: 1,
        severity: "ketho",
        code: "NDK032",
        message: "'kel' dwaro 'kaka <nying>' mondo omiye nying' e fayil.",
        suggestion: 'Ndik kama: kel "@math" kaka math',
      });
    }
  }

  // Run full lexer + parser + semantic analyzer in Dholuo ('luo')
  try {
    const tokens = tokenize(src);
    const prog = parse(tokens);
    const an = new Analyzer();
    an.analyze(prog);
    for (const w of an.warnings) {
      const diag = w.toDiagnostic("luo", "warning");
      findings.push({
        line: diag.line,
        col: diag.col,
        severity: "siem",
        code: "NDK101",
        message: diag.message,
        suggestion: diag.hint ?? "Non chik mar ndiko e layn ni.",
      });
    }
    for (const e of an.errors) {
      const diag = e.toDiagnostic("luo", "error");
      findings.push({
        line: diag.line,
        col: diag.col,
        severity: "ketho",
        code: "NDK102",
        message: diag.message,
        suggestion: diag.hint ?? "Los ketho ni mondo kod oringi maber.",
      });
    }
  } catch (ex) {
    if (ex instanceof AbuyaError) {
      const diag = ex.toDiagnostic("luo", "error");
      findings.push({
        line: diag.line,
        col: diag.col,
        severity: "ketho",
        code: "NDK100",
        message: diag.message,
        suggestion: diag.hint ?? "Non chano mar ndiko e layn ni.",
      });
    }
  }

  // Deduplicate identical line+col+message findings
  const seen = new Set<string>();
  const unique: NdikFinding[] = [];
  for (const f of findings) {
    const k = `${f.line}:${f.col}:${f.severity}:${f.message}`;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(f);
    }
  }
  unique.sort((a, b) => a.line - b.line || a.col - b.col);

  const errors = unique.filter((f) => f.severity === "ketho").length;
  const warnings = unique.filter((f) => f.severity === "siem").length;
  return {
    ok: errors === 0,
    findings: unique,
    errors,
    warnings,
  };
}

export function formatNdikReport(report: NdikReport, filename = "<stdin>"): string {
  if (report.findings.length === 0) {
    return `${filename}: BER (ndiko duto okalo nonro mar Dholuo)\n`;
  }
  const lines: string[] = [];
  for (const f of report.findings) {
    lines.push(`${f.severity}[${f.code}] ${filename}:${f.line}:${f.col}: ${f.message}`);
    lines.push(`  = paro: ${f.suggestion}`);
  }
  lines.push(`Ndik orumo: ketho ${report.errors}, siem ${report.warnings}.`);
  return lines.join("\n") + "\n";
}
