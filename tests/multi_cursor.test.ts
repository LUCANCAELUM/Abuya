import test from "node:test";
import assert from "node:assert/strict";
import {
  collapseToPrimaryCursor,
  computeAllOccurrenceSelections,
  computeCursorsAtLineEnds,
  computeNextOccurrenceSelection,
  computeVerticalCursorAddition,
  findWordBoundsAt,
  formatCursorSummary,
} from "../ide/src/language/multiCursor";

const SAMPLE = [
  "tich okwano(namba: Duto) -> Duto !{ler} {",
  "    ket x = namba + 1",
  "    ket y = namba * 2",
  "    ndik(namba)",
  "    dwok x + y + namba",
  "}",
].join("\n");

test("findWordBoundsAt resolves identifier under caret", () => {
  const line = "    ket total = namba + 1";
  const b = findWordBoundsAt(line, 18);
  assert.deepEqual(b, { startCol: 17, endCol: 22, word: "namba" });
});

test("computeNextOccurrenceSelection selects word first, then walks subsequent occurrences", () => {
  // Start with collapsed cursor inside 'namba' on line 1 (col 13)
  const s0 = [
    {
      selectionStartLineNumber: 1,
      selectionStartColumn: 13,
      positionLineNumber: 1,
      positionColumn: 13,
    },
  ];
  const s1 = computeNextOccurrenceSelection(SAMPLE, s0);
  assert.equal(s1.length, 1);
  assert.deepEqual(s1[0], {
    selectionStartLineNumber: 1,
    selectionStartColumn: 13,
    positionLineNumber: 1,
    positionColumn: 18,
  });

  const s2 = computeNextOccurrenceSelection(SAMPLE, s1);
  assert.equal(s2.length, 2);
  assert.equal(s2[1].positionLineNumber, 2);

  const s3 = computeNextOccurrenceSelection(SAMPLE, s2);
  assert.equal(s3.length, 3);
  assert.equal(s3[2].positionLineNumber, 3);

  const s4 = computeNextOccurrenceSelection(SAMPLE, s3);
  assert.equal(s4.length, 4);
  assert.equal(s4[3].positionLineNumber, 4);

  const s5 = computeNextOccurrenceSelection(SAMPLE, s4);
  assert.equal(s5.length, 5);
  assert.equal(s5[4].positionLineNumber, 5);

  // Additional invocation once all matches are selected stays idempotent
  const s6 = computeNextOccurrenceSelection(SAMPLE, s5);
  assert.equal(s6.length, 5);
});

test("computeAllOccurrenceSelections selects all whole-word matches", () => {
  const all = computeAllOccurrenceSelections(SAMPLE, [
    {
      selectionStartLineNumber: 2,
      selectionStartColumn: 13,
      positionLineNumber: 2,
      positionColumn: 13,
    },
  ]);
  assert.equal(all.length, 5);
  assert.deepEqual(
    all.map((s) => s.positionLineNumber),
    [1, 2, 3, 4, 5],
  );
});

test("computeVerticalCursorAddition adds cursors above/below clamped to line length", () => {
  const start = [
    {
      selectionStartLineNumber: 2,
      selectionStartColumn: 10,
      positionLineNumber: 2,
      positionColumn: 10,
    },
  ];
  const below1 = computeVerticalCursorAddition(SAMPLE, start, "below");
  assert.equal(below1.length, 2);
  assert.equal(below1[1].positionLineNumber, 3);
  assert.equal(below1[1].positionColumn, 10);

  const below2 = computeVerticalCursorAddition(SAMPLE, below1, "below");
  assert.equal(below2.length, 3);
  assert.equal(below2[2].positionLineNumber, 4);

  const above1 = computeVerticalCursorAddition(SAMPLE, below2, "above");
  assert.equal(above1.length, 4);
  assert.equal(above1[3].positionLineNumber, 1);

  // Cannot go above line 1
  const clamped = computeVerticalCursorAddition(SAMPLE, above1, "above");
  assert.equal(clamped.length, 4);
});

test("computeCursorsAtLineEnds places cursors at end of each selected line", () => {
  const multiLineSel = [
    {
      selectionStartLineNumber: 2,
      selectionStartColumn: 5,
      positionLineNumber: 4,
      positionColumn: 12,
    },
  ];
  const ends = computeCursorsAtLineEnds(SAMPLE, multiLineSel);
  assert.equal(ends.length, 3);
  assert.deepEqual(
    ends.map((c) => [c.positionLineNumber, c.positionColumn]),
    [
      [2, 22],
      [3, 22],
      [4, 16],
    ],
  );
});

test("collapseToPrimaryCursor and formatCursorSummary", () => {
  const collapsed = collapseToPrimaryCursor([
    {
      selectionStartLineNumber: 2,
      selectionStartColumn: 5,
      positionLineNumber: 2,
      positionColumn: 10,
    },
    {
      selectionStartLineNumber: 3,
      selectionStartColumn: 5,
      positionLineNumber: 3,
      positionColumn: 10,
    },
  ]);
  assert.equal(collapsed.length, 1);
  assert.equal(collapsed[0].selectionStartColumn, 10);
  assert.equal(formatCursorSummary(2, 10, 1), "Ln 2, Col 10");
  assert.equal(formatCursorSummary(2, 10, 4), "Ln 2, Col 10 (4 cursors)");
});
