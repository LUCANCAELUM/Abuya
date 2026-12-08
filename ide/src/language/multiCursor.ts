export interface CursorSelectionRange {
  selectionStartLineNumber: number;
  selectionStartColumn: number;
  positionLineNumber: number;
  positionColumn: number;
}

export type MultiCursorCommand =
  | "addCursorAbove"
  | "addCursorBelow"
  | "addNextOccurrence"
  | "selectAllOccurrences"
  | "addCursorsToLineEnds"
  | "collapseCursors";

const WORD_CHAR_RE = /[\p{L}\p{N}_$]/u;

export function splitLinesNormalized(text: string): string[] {
  return text.replace(/\r\n/g, "\n").split("\n");
}

export function isSelectionEmpty(sel: CursorSelectionRange): boolean {
  return (
    sel.selectionStartLineNumber === sel.positionLineNumber &&
    sel.selectionStartColumn === sel.positionColumn
  );
}

export function normalizeSelectionBounds(sel: CursorSelectionRange): {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
} {
  const startBefore =
    sel.selectionStartLineNumber < sel.positionLineNumber ||
    (sel.selectionStartLineNumber === sel.positionLineNumber &&
      sel.selectionStartColumn <= sel.positionColumn);

  if (startBefore) {
    return {
      startLine: sel.selectionStartLineNumber,
      startCol: sel.selectionStartColumn,
      endLine: sel.positionLineNumber,
      endCol: sel.positionColumn,
    };
  }
  return {
    startLine: sel.positionLineNumber,
    startCol: sel.positionColumn,
    endLine: sel.selectionStartLineNumber,
    endCol: sel.selectionStartColumn,
  };
}

export function selectionKey(sel: CursorSelectionRange): string {
  const b = normalizeSelectionBounds(sel);
  return `${b.startLine}:${b.startCol}-${b.endLine}:${b.endCol}`;
}

export function deduplicateSelections(selections: CursorSelectionRange[]): CursorSelectionRange[] {
  const seen = new Set<string>();
  const out: CursorSelectionRange[] = [];
  for (const s of selections) {
    const k = selectionKey(s);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}

export function getTextForSelection(text: string, sel: CursorSelectionRange): string {
  const lines = splitLinesNormalized(text);
  const b = normalizeSelectionBounds(sel);
  if (b.startLine < 1 || b.endLine > lines.length) return "";
  if (b.startLine === b.endLine) {
    return lines[b.startLine - 1].slice(b.startCol - 1, b.endCol - 1);
  }
  const chunks: string[] = [];
  chunks.push(lines[b.startLine - 1].slice(b.startCol - 1));
  for (let ln = b.startLine + 1; ln < b.endLine; ln++) {
    chunks.push(lines[ln - 1]);
  }
  chunks.push(lines[b.endLine - 1].slice(0, b.endCol - 1));
  return chunks.join("\n");
}

export function findWordBoundsAt(
  lineText: string,
  column1Based: number,
): { startCol: number; endCol: number; word: string } | null {
  if (!lineText) return null;
  const maxIdx = lineText.length - 1;
  let idx = Math.max(0, Math.min(column1Based - 1, lineText.length));

  if (idx > maxIdx || !WORD_CHAR_RE.test(lineText[idx])) {
    if (idx > 0 && WORD_CHAR_RE.test(lineText[idx - 1])) {
      idx -= 1;
    } else {
      return null;
    }
  }

  let start = idx;
  while (start > 0 && WORD_CHAR_RE.test(lineText[start - 1])) {
    start -= 1;
  }
  let end = idx + 1;
  while (end < lineText.length && WORD_CHAR_RE.test(lineText[end])) {
    end += 1;
  }

  return {
    startCol: start + 1,
    endCol: end + 1,
    word: lineText.slice(start, end),
  };
}

export function findAllOccurrences(
  text: string,
  needle: string,
  wholeWord: boolean,
): CursorSelectionRange[] {
  if (!needle) return [];
  const normalized = text.replace(/\r\n/g, "\n");
  const needleNorm = needle.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");

  // Compute line start offsets for O(log N) / linear mapping
  const lineStarts: number[] = [];
  let offset = 0;
  for (const ln of lines) {
    lineStarts.push(offset);
    offset += ln.length + 1;
  }

  const offsetToPos = (off: number): { line: number; col: number } => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid] <= off) {
        if (mid === lineStarts.length - 1 || lineStarts[mid + 1] > off) {
          return { line: mid + 1, col: off - lineStarts[mid] + 1 };
        }
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return { line: 1, col: 1 };
  };

  const results: CursorSelectionRange[] = [];
  let searchIdx = 0;
  while (searchIdx <= normalized.length - needleNorm.length) {
    const found = normalized.indexOf(needleNorm, searchIdx);
    if (found === -1) break;

    let valid = true;
    if (wholeWord) {
      const before = found > 0 ? normalized[found - 1] : "";
      const after =
        found + needleNorm.length < normalized.length
          ? normalized[found + needleNorm.length]
          : "";
      if ((before && WORD_CHAR_RE.test(before)) || (after && WORD_CHAR_RE.test(after))) {
        valid = false;
      }
    }

    if (valid) {
      const startPos = offsetToPos(found);
      const endPos = offsetToPos(found + needleNorm.length);
      results.push({
        selectionStartLineNumber: startPos.line,
        selectionStartColumn: startPos.col,
        positionLineNumber: endPos.line,
        positionColumn: endPos.col,
      });
    }

    searchIdx = found + Math.max(1, needleNorm.length);
  }

  return results;
}

function resolveSearchQuery(
  text: string,
  primary: CursorSelectionRange,
): { needle: string; wholeWord: boolean; initialSelection: CursorSelectionRange } | null {
  const lines = splitLinesNormalized(text);
  if (isSelectionEmpty(primary)) {
    const lineText = lines[primary.positionLineNumber - 1] ?? "";
    const bounds = findWordBoundsAt(lineText, primary.positionColumn);
    if (!bounds) return null;
    return {
      needle: bounds.word,
      wholeWord: true,
      initialSelection: {
        selectionStartLineNumber: primary.positionLineNumber,
        selectionStartColumn: bounds.startCol,
        positionLineNumber: primary.positionLineNumber,
        positionColumn: bounds.endCol,
      },
    };
  }

  const selectedText = getTextForSelection(text, primary);
  if (!selectedText) return null;
  const wholeWord = /^[\p{L}\p{N}_$]+$/u.test(selectedText) && isWholeWordSelection(text, primary);
  return {
    needle: selectedText,
    wholeWord,
    initialSelection: primary,
  };
}

function isWholeWordSelection(text: string, sel: CursorSelectionRange): boolean {
  const lines = splitLinesNormalized(text);
  const b = normalizeSelectionBounds(sel);
  if (b.startLine !== b.endLine) return false;
  const line = lines[b.startLine - 1] ?? "";
  const before = b.startCol > 1 ? line[b.startCol - 2] : "";
  const after = b.endCol - 1 < line.length ? line[b.endCol - 1] : "";
  return !(before && WORD_CHAR_RE.test(before)) && !(after && WORD_CHAR_RE.test(after));
}

/**
 * Implements Ctrl+D behavior:
 * - First invocation on collapsed cursor selects the word under the cursor.
 * - Subsequent invocations find the next occurrence after the last added selection
 *   (wrapping around) and append it cleanly.
 */
export function computeNextOccurrenceSelection(
  text: string,
  currentSelections: CursorSelectionRange[],
): CursorSelectionRange[] {
  if (currentSelections.length === 0) return currentSelections;
  const primary = currentSelections[0];
  const resolved = resolveSearchQuery(text, primary);
  if (!resolved) return currentSelections;

  if (isSelectionEmpty(primary) && currentSelections.length === 1) {
    return [resolved.initialSelection];
  }

  const allMatches = findAllOccurrences(text, resolved.needle, resolved.wholeWord);
  if (allMatches.length <= 1) return currentSelections;

  const existingKeys = new Set(currentSelections.map(selectionKey));
  const anchor = currentSelections[currentSelections.length - 1];
  const anchorBounds = normalizeSelectionBounds(anchor);

  const isAfterAnchor = (candidate: CursorSelectionRange): boolean => {
    const b = normalizeSelectionBounds(candidate);
    if (b.startLine > anchorBounds.endLine) return true;
    if (b.startLine === anchorBounds.endLine && b.startCol >= anchorBounds.endCol) return true;
    return false;
  };

  let nextMatch = allMatches.find((m) => isAfterAnchor(m) && !existingKeys.has(selectionKey(m)));
  if (!nextMatch) {
    nextMatch = allMatches.find((m) => !existingKeys.has(selectionKey(m)));
  }
  if (!nextMatch) return currentSelections;

  return deduplicateSelections([...currentSelections, nextMatch]);
}

/**
 * Implements Ctrl+Shift+L behavior: selects all occurrences of the current selection or word.
 */
export function computeAllOccurrenceSelections(
  text: string,
  currentSelections: CursorSelectionRange[],
): CursorSelectionRange[] {
  if (currentSelections.length === 0) return currentSelections;
  const resolved = resolveSearchQuery(text, currentSelections[0]);
  if (!resolved) return currentSelections;
  const allMatches = findAllOccurrences(text, resolved.needle, resolved.wholeWord);
  if (allMatches.length === 0) return currentSelections;
  return deduplicateSelections(allMatches);
}

/**
 * Implements Ctrl+Alt+Up / Ctrl+Alt+Down behavior:
 * Adds a cursor on the line above the topmost cursor or below the bottommost cursor.
 */
export function computeVerticalCursorAddition(
  text: string,
  currentSelections: CursorSelectionRange[],
  direction: "above" | "below",
): CursorSelectionRange[] {
  if (currentSelections.length === 0) return currentSelections;
  const lines = splitLinesNormalized(text);
  const lineCount = Math.max(1, lines.length);

  let targetRef = currentSelections[0];
  for (const s of currentSelections) {
    if (direction === "above" && s.positionLineNumber < targetRef.positionLineNumber) {
      targetRef = s;
    } else if (direction === "below" && s.positionLineNumber > targetRef.positionLineNumber) {
      targetRef = s;
    }
  }

  const nextLine =
    direction === "above"
      ? targetRef.positionLineNumber - 1
      : targetRef.positionLineNumber + 1;

  if (nextLine < 1 || nextLine > lineCount) {
    return currentSelections;
  }

  const lineLen = lines[nextLine - 1]?.length ?? 0;
  const nextCol = Math.max(1, Math.min(targetRef.positionColumn, lineLen + 1));

  const added: CursorSelectionRange = {
    selectionStartLineNumber: nextLine,
    selectionStartColumn: nextCol,
    positionLineNumber: nextLine,
    positionColumn: nextCol,
  };

  return deduplicateSelections([...currentSelections, added]);
}

/**
 * Implements Shift+Alt+I behavior: places a collapsed cursor at the end of every selected line.
 */
export function computeCursorsAtLineEnds(
  text: string,
  currentSelections: CursorSelectionRange[],
): CursorSelectionRange[] {
  if (currentSelections.length === 0) return currentSelections;
  const lines = splitLinesNormalized(text);
  const lineSet = new Set<number>();

  for (const sel of currentSelections) {
    const b = normalizeSelectionBounds(sel);
    for (let ln = b.startLine; ln <= b.endLine; ln++) {
      if (ln >= 1 && ln <= lines.length) {
        lineSet.add(ln);
      }
    }
  }

  const sortedLines = Array.from(lineSet).sort((a, b) => a - b);
  return sortedLines.map((ln) => {
    const endCol = (lines[ln - 1]?.length ?? 0) + 1;
    return {
      selectionStartLineNumber: ln,
      selectionStartColumn: endCol,
      positionLineNumber: ln,
      positionColumn: endCol,
    };
  });
}

export function collapseToPrimaryCursor(
  currentSelections: CursorSelectionRange[],
): CursorSelectionRange[] {
  if (currentSelections.length === 0) return currentSelections;
  const primary = currentSelections[0];
  return [
    {
      selectionStartLineNumber: primary.positionLineNumber,
      selectionStartColumn: primary.positionColumn,
      positionLineNumber: primary.positionLineNumber,
      positionColumn: primary.positionColumn,
    },
  ];
}

export function formatCursorSummary(line: number, col: number, count = 1): string {
  return count > 1 ? `Ln ${line}, Col ${col} (${count} cursors)` : `Ln ${line}, Col ${col}`;
}
