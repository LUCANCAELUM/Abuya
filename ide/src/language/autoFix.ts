import type { ParsedDiagnostic } from "./errorParser";

export interface DiagnosticTextEdit {
  startLine: number; // 1-based
  startCol: number;  // 1-based
  endLine: number;   // 1-based
  endCol: number;    // 1-based
  newText: string;
}

export interface DiagnosticFix {
  title: string;
  dholuoTitle: string;
  diagnosticId: string;
  code: string;
  edit: DiagnosticTextEdit;
}

const ENGLISH_TO_DHOLUO_KEYWORD: Record<string, string> = {
  function: "tich",
  def: "tich",
  fn: "tich",
  func: "tich",
  let: "ket",
  var: "ket",
  const: "chik",
  if: "ka",
  else: "to",
  elif: "to_ka",
  while: "kinde",
  for: "kuom",
  in: "e",
  repeat: "kendo",
  times: "sa",
  loop: "kendo",
  return: "dwoko",
  yield: "chiw_achiel",
  print: "nyis",
  println: "nyis",
  echo: "nyis",
  break: "wuok",
  continue: "dhi_nyime",
  true: "adier",
  false: "miriambo",
  null: "onge",
  nil: "onge",
  none: "Onge",
  None: "Onge",
  Some: "Nitie",
  some: "Nitie",
  undefined: "Onge",
  and: "kod",
  or: "kata",
  not: "ok",
  import: "kel",
  as: "kaka",
  export: "chiw_oko",
  type: "kido",
  class: "kido_gik",
  struct: "kido_kit",
  interface: "chik_tich",
  trait: "kido_chwech",
  impl: "kido_tim",
  enum: "kido_nyisi",
  match: "nyiso",
  switch: "pimo",
  case: "kaka_ni",
  default: "moromore",
  try: "tem",
  catch: "kawo",
  throw: "chiw",
  finally: "gikone",
  async: "tich_machiegni",
  await: "rit_nyaka",
  // Types
  I8: "Namba8",
  i8: "Namba8",
  I16: "Namba16",
  i16: "Namba16",
  I32: "Namba32",
  i32: "Namba32",
  I64: "Namba64",
  i64: "Namba64",
  I128: "Namba128",
  i128: "Namba128",
  U8: "Kwan8",
  u8: "Kwan8",
  U16: "Kwan16",
  u16: "Kwan16",
  U32: "Kwan32",
  u32: "Kwan32",
  U64: "Kwan64",
  u64: "Kwan64",
  U128: "Kwan128",
  u128: "Kwan128",
  F32: "Ratong32",
  f32: "Ratong32",
  F64: "Ratong64",
  f64: "Ratong64",
  Int: "Namba64",
  int: "Namba64",
  Float: "Ratong64",
  float: "Ratong64",
  Bool: "AdierMiriambo",
  bool: "AdierMiriambo",
  Char: "Nukta",
  char: "Nukta",
  String: "Wach",
  string: "Wach",
  str: "Wach",
  Unit: "Onge",
  unit: "Onge",
  Void: "Onge",
  void: "Onge",
  Never: "OkBi",
  never: "OkBi",
  Array: "Chok",
  array: "Chok",
  Slice: "Ngado",
  slice: "Ngado",
  List: "Chan",
  list: "Chan",
  Map: "KarLoko",
  map: "KarLoko",
  Set: "Kanyakla",
  set: "Kanyakla",
  Tuple: "Riw",
  tuple: "Riw",
  Option: "Yiero",
  option: "Yiero",
  Result: "Duoko",
  result: "Duoko",
};

const ENGLISH_TO_DHOLUO_EFFECT: Record<string, string> = {
  pure: "ler",
  mut: "lok",
  io: "nyis",
  net: "mbui",
  sys: "piny",
  clock: "sawa",
  unsafe: "keth",
  ui: "neno",
  hw: "sim",
  db: "kanyo",
  ai: "rieko",
};

function stripComment(line: string): { codePart: string; commentPart: string } {
  let inStr = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i - 1] !== "\\") {
      inStr = !inStr;
    } else if (!inStr && ((ch === "/" && line[i + 1] === "/") || ch === "#")) {
      return {
        codePart: line.slice(0, i),
        commentPart: line.slice(i),
      };
    }
  }
  return { codePart: line, commentPart: "" };
}

function findEnclosingFunctionLine(lines: string[], fromLine1: number): number {
  for (let ln = Math.min(fromLine1, lines.length); ln >= 1; ln--) {
    const lineText = lines[ln - 1];
    if (/^\s*(?:tich|miyo)\s+[\p{L}_][\p{L}\p{M}\p{N}_]*\s*\(/u.test(lineText)) {
      return ln;
    }
  }
  return -1;
}

export function applyTextEdit(code: string, edit: DiagnosticTextEdit): string {
  const lines = code.split(/\r?\n/);
  const sLineIdx = Math.max(0, Math.min(lines.length - 1, edit.startLine - 1));
  const eLineIdx = Math.max(0, Math.min(lines.length - 1, edit.endLine - 1));
  const sColIdx = Math.max(0, edit.startCol - 1);
  const eColIdx = Math.max(0, edit.endCol - 1);

  const prefix = lines[sLineIdx].slice(0, sColIdx);
  const suffix = lines[eLineIdx].slice(eColIdx);
  const replacementLines = `${prefix}${edit.newText}${suffix}`.split(/\r?\n/);

  const updated = [
    ...lines.slice(0, sLineIdx),
    ...replacementLines,
    ...lines.slice(eLineIdx + 1),
  ];
  return updated.join("\n");
}

export function computeDiagnosticFix(code: string, diag: ParsedDiagnostic): DiagnosticFix | null {
  const lines = code.split(/\r?\n/);
  const line1 = Math.max(1, Math.min(diag.line, lines.length));
  const lineText = lines[line1 - 1] ?? "";
  const col1 = Math.max(1, diag.col);

  // 1. E_PURE_DHOLUO or forbidden English vocabulary/effects
  if (diag.code === "E_PURE_DHOLUO" || diag.code === "E_UNKNOWN_EFFECT") {
    // Check effect annotation !{pure} -> !{ler}
    const effQuoted = /['"`]!\{([a-zA-Z0-9_]+)\}['"`]/.exec(diag.message) ??
      /unknown Dholuo effect ['"`]([a-zA-Z0-9_]+)['"`]/i.exec(diag.message);
    if (effQuoted) {
      const engEff = effQuoted[1];
      const dhoEff = ENGLISH_TO_DHOLUO_EFFECT[engEff.toLowerCase()];
      if (dhoEff) {
        const effRegex = new RegExp(`(!\\{[^}]*?)\\b${engEff}\\b([^}]*\\})`);
        const m = effRegex.exec(lineText);
        if (m && m.index !== undefined) {
          const wordOffset = lineText.indexOf(engEff, m.index);
          if (wordOffset >= 0) {
            return {
              title: `Replace effect '${engEff}' with '${dhoEff}'`,
              dholuoTitle: `Lok '${engEff}' gi '${dhoEff}'`,
              diagnosticId: diag.id,
              code: diag.code,
              edit: {
                startLine: line1,
                startCol: wordOffset + 1,
                endLine: line1,
                endCol: wordOffset + 1 + engEff.length,
                newText: dhoEff,
              },
            };
          }
        }
      }
    }

    // Check quoted keyword or type name
    const quoted = /['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]/.exec(diag.message);
    if (quoted) {
      const engWord = quoted[1];
      let dhoWord = ENGLISH_TO_DHOLUO_KEYWORD[engWord] ?? ENGLISH_TO_DHOLUO_EFFECT[engWord];
      if (!dhoWord) {
        const useMatch = /Use (?:pure )?Dholuo [^'"`]*['"`]([A-Za-z_][A-Za-z0-9_]*)['"`]/i.exec(diag.message);
        if (useMatch) {
          dhoWord = useMatch[1];
        }
      }
      if (dhoWord) {
        const wordRe = new RegExp(`\\b${engWord}\\b`, "g");
        let bestMatch: RegExpExecArray | null = null;
        let bestDist = Number.MAX_SAFE_INTEGER;
        let m: RegExpExecArray | null;
        while ((m = wordRe.exec(lineText)) !== null) {
          const dist = Math.abs(m.index + 1 - col1);
          if (dist < bestDist) {
            bestDist = dist;
            bestMatch = m;
          }
        }
        if (bestMatch) {
          return {
            title: `Replace '${engWord}' with Dholuo '${dhoWord}'`,
            dholuoTitle: `Lok '${engWord}' gi '${dhoWord}'`,
            diagnosticId: diag.id,
            code: diag.code,
            edit: {
              startLine: line1,
              startCol: bestMatch.index + 1,
              endLine: line1,
              endCol: bestMatch.index + 1 + engWord.length,
              newText: dhoWord,
            },
          };
        }
      }
    }
  }

  // 2. E_PARSE / SyntaxError (missing semicolon, colon, closing delimiters, 'e', 'sa')
  if (diag.code === "E_PARSE" || diag.code === "SyntaxError") {
    if (diag.message.includes("expected ';'")) {
      // Often parser reports missing ';' on the NEXT token (possibly next line)
      let targetLine1 = line1;
      const beforeCursor = lineText.slice(0, Math.max(0, col1 - 1)).trim();
      if (beforeCursor.length === 0 && targetLine1 > 1) {
        targetLine1 = line1 - 1;
        while (targetLine1 > 1 && stripComment(lines[targetLine1 - 1]).codePart.trim() === "") {
          targetLine1 -= 1;
        }
      }
      const targetText = lines[targetLine1 - 1] ?? "";
      const { codePart } = stripComment(targetText);
      const trimmedRight = codePart.replace(/\s+$/, "");
      if (trimmedRight && !trimmedRight.endsWith(";") && !trimmedRight.endsWith("{")) {
        const insertCol = trimmedRight.length + 1;
        return {
          title: `Insert missing ';' on line ${targetLine1}`,
          dholuoTitle: `Ket ';' ma orem e lain ${targetLine1}`,
          diagnosticId: diag.id,
          code: diag.code,
          edit: {
            startLine: targetLine1,
            startCol: insertCol,
            endLine: targetLine1,
            endCol: insertCol,
            newText: ";",
          },
        };
      }
    }

    if (diag.message.includes("expected ')'")) {
      const { codePart } = stripComment(lineText);
      const semiIdx = codePart.lastIndexOf(";");
      const braceIdx = codePart.lastIndexOf("{");
      let insertCol = codePart.replace(/\s+$/, "").length + 1;
      if (semiIdx >= 0) insertCol = semiIdx + 1;
      else if (braceIdx >= 0) insertCol = braceIdx + 1;
      return {
        title: `Insert missing ')' on line ${line1}`,
        dholuoTitle: `Ket ')' ma orem e lain ${line1}`,
        diagnosticId: diag.id,
        code: diag.code,
        edit: {
          startLine: line1,
          startCol: insertCol,
          endLine: line1,
          endCol: insertCol,
          newText: ")",
        },
      };
    }

    if (diag.message.includes("expected '}'")) {
      const insertLine = lines.length;
      const lastLen = (lines[insertLine - 1] ?? "").length + 1;
      return {
        title: "Append missing '}' closing brace",
        dholuoTitle: "Ket '}' ma loko kido",
        diagnosticId: diag.id,
        code: diag.code,
        edit: {
          startLine: insertLine,
          startCol: lastLen,
          endLine: insertLine,
          endCol: lastLen,
          newText: "\n}",
        },
      };
    }

    if (diag.message.includes("expected ':'")) {
      const { codePart } = stripComment(lineText);
      const trimmedRight = codePart.replace(/\s+$/, "");
      if (!trimmedRight.endsWith(":")) {
        return {
          title: `Insert missing ':' on line ${line1}`,
          dholuoTitle: `Ket ':' ma orem e lain ${line1}`,
          diagnosticId: diag.id,
          code: diag.code,
          edit: {
            startLine: line1,
            startCol: trimmedRight.length + 1,
            endLine: line1,
            endCol: trimmedRight.length + 1,
            newText: ":",
          },
        };
      }
    }

    if (diag.message.includes("expected 'e' after loop variable")) {
      return {
        title: "Insert missing 'e' in loop",
        dholuoTitle: "Ket 'e' e kinde mar dwoko",
        diagnosticId: diag.id,
        code: diag.code,
        edit: {
          startLine: line1,
          startCol: col1,
          endLine: line1,
          endCol: col1,
          newText: "e ",
        },
      };
    }

    if (diag.message.includes("expected 'sa' after repeat count")) {
      return {
        title: "Insert missing 'sa' after repeat count",
        dholuoTitle: "Ket 'sa' bang kwan mar kendo",
        diagnosticId: diag.id,
        code: diag.code,
        edit: {
          startLine: line1,
          startCol: col1,
          endLine: line1,
          endCol: col1,
          newText: "sa ",
        },
      };
    }
  }

  // 3. Lexical unclosed string or effect annotation
  if (diag.code === "E_LEX_UNTERM_STR") {
    const { codePart } = stripComment(lineText);
    const trimmed = codePart.replace(/\s+$/, "");
    return {
      title: `Close unterminated string literal on line ${line1}`,
      dholuoTitle: `Lor wach '"' e lain ${line1}`,
      diagnosticId: diag.id,
      code: diag.code,
      edit: {
        startLine: line1,
        startCol: trimmed.length + 1,
        endLine: line1,
        endCol: trimmed.length + 1,
        newText: '"',
      },
    };
  }

  if (diag.code === "E_LEX_EFFECT") {
    const braceIdx = lineText.indexOf("{", lineText.indexOf("!{") + 2);
    const insertCol = braceIdx >= 0 ? braceIdx + 1 : lineText.length + 1;
    return {
      title: `Close effect annotation '!{...}' on line ${line1}`,
      dholuoTitle: `Lor !{...} e lain ${line1}`,
      diagnosticId: diag.id,
      code: diag.code,
      edit: {
        startLine: line1,
        startCol: insertCol,
        endLine: line1,
        endCol: insertCol,
        newText: braceIdx >= 0 ? "} " : "}",
      },
    };
  }

  // 4. Missing effect capability on enclosing function (E_EFFECT_CALL / E_EFFECT_BLOCK / E_EFFECT_PURE / E_EFFECT_MUT)
  if (
    diag.code === "E_EFFECT_CALL" ||
    diag.code === "E_EFFECT_BLOCK" ||
    diag.code === "E_EFFECT_PURE" ||
    diag.code === "E_EFFECT_MUT"
  ) {
    const effMatch =
      /!\{([a-zA-Z_]+)\}/.exec(diag.hint ?? "") ??
      /requiring\s+!\{([a-zA-Z_]+)\}/.exec(diag.message) ??
      /block effect ['"`]!\{([a-zA-Z_]+)\}['"`]/.exec(diag.message) ??
      /!\{([a-zA-Z_]+)\}/.exec(diag.message);
    if (effMatch) {
      const neededEff = effMatch[1];
      const fnLine1 = findEnclosingFunctionLine(lines, line1);
      if (fnLine1 > 0) {
        const fnText = lines[fnLine1 - 1];
        const existingEff = /!\{([^}]*)\}/.exec(fnText);
        if (existingEff && existingEff.index !== undefined) {
          const inner = existingEff[1].trim();
          if (!inner.split(",").map((s) => s.trim()).includes(neededEff)) {
            const closeBraceCol = existingEff.index + existingEff[0].length;
            const prefix = inner.length > 0 ? ", " : "";
            return {
              title: `Add effect '!{${neededEff}}' to enclosing function`,
              dholuoTitle: `Med '${neededEff}' e !{...} mar tich`,
              diagnosticId: diag.id,
              code: diag.code,
              edit: {
                startLine: fnLine1,
                startCol: closeBraceCol,
                endLine: fnLine1,
                endCol: closeBraceCol,
                newText: `${prefix}${neededEff}`,
              },
            };
          }
        } else {
          const openBodyIdx = fnText.lastIndexOf("{");
          if (openBodyIdx >= 0) {
            return {
              title: `Declare '!{${neededEff}}' on enclosing function`,
              dholuoTitle: `Ket '!{${neededEff}}' e tich`,
              diagnosticId: diag.id,
              code: diag.code,
              edit: {
                startLine: fnLine1,
                startCol: openBodyIdx + 1,
                endLine: fnLine1,
                endCol: openBodyIdx + 1,
                newText: `!{${neededEff}} `,
              },
            };
          }
        }
      }
    }
  }

  // 5. E_DANGLING_REF: returning &local -> suggest ^local
  if (diag.code === "E_DANGLING_REF") {
    const m = /(&!|&)([\p{L}_][\p{L}\p{M}\p{N}_]*)/u.exec(lineText);
    if (m && m.index !== undefined) {
      return {
        title: `Transfer ownership with '^${m[2]}' instead of returning borrow`,
        dholuoTitle: `Tii gi '^${m[2]}' kar '${m[1]}${m[2]}'`,
        diagnosticId: diag.id,
        code: diag.code,
        edit: {
          startLine: line1,
          startCol: m.index + 1,
          endLine: line1,
          endCol: m.index + 1 + m[1].length,
          newText: "^",
        },
      };
    }
  }

  // 6. E_MUT_THROUGH_SHARED: change &param to &!param in enclosing function signature
  if (diag.code === "E_MUT_THROUGH_SHARED") {
    const varMatch = /['"`]([\p{L}_][\p{L}\p{M}\p{N}_]*)['"`]/u.exec(diag.message);
    if (varMatch) {
      const varName = varMatch[1];
      const fnLine1 = findEnclosingFunctionLine(lines, line1);
      if (fnLine1 > 0) {
        const fnText = lines[fnLine1 - 1];
        const borrowRe = new RegExp(`&(${varName})\\b`);
        const m = borrowRe.exec(fnText);
        if (m && m.index !== undefined && fnText[m.index + 1] !== "!") {
          return {
            title: `Upgrade '&${varName}' parameter to exclusive borrow '&!${varName}'`,
            dholuoTitle: `Lok '&${varName}' obed '&!${varName}'`,
            diagnosticId: diag.id,
            code: diag.code,
            edit: {
              startLine: fnLine1,
              startCol: m.index + 1,
              endLine: fnLine1,
              endCol: m.index + 2,
              newText: "&!",
            },
          };
        }
      }
    }
  }

  // 7. E_REDECL: convert duplicate `ket x: T = v;` -> `x = v;`
  if (diag.code === "E_REDECL") {
    const m = /^(\s*)(?:ket|chwech)\s+(?:[\^&!]*\s*)?([\p{L}_][\p{L}\p{M}\p{N}_]*)(?:\s*:\s*[^=]+)?(\s*=.*)$/u.exec(
      lineText,
    );
    if (m) {
      return {
        title: `Convert duplicate declaration of '${m[2]}' into reassignment`,
        dholuoTitle: `Lok chwech mar '${m[2]}' obed keto kende`,
        diagnosticId: diag.id,
        code: diag.code,
        edit: {
          startLine: line1,
          startCol: 1,
          endLine: line1,
          endCol: lineText.length + 1,
          newText: `${m[1]}${m[2]}${m[3]}`,
        },
      };
    }
  }

  return null;
}

export function autoFixCode(
  code: string,
  diagnostics: ParsedDiagnostic[],
): { fixedCode: string; fixedCount: number; appliedFixes: string[] } {
  let fixedCode = code;
  let fixedCount = 0;
  const appliedFixes: string[] = [];

  // Process diagnostics from bottom-most line to top-most so earlier line/col positions stay valid,
  // and re-compute against the current fixedCode for each diagnostic.
  const ordered = [...diagnostics].sort((a, b) => {
    if (b.line !== a.line) return b.line - a.line;
    return b.col - a.col;
  });

  for (const diag of ordered) {
    const fix = computeDiagnosticFix(fixedCode, diag);
    if (!fix) continue;
    const nextCode = applyTextEdit(fixedCode, fix.edit);
    if (nextCode !== fixedCode) {
      fixedCode = nextCode;
      fixedCount += 1;
      appliedFixes.push(fix.title);
    }
  }

  return { fixedCode, fixedCount, appliedFixes };
}
