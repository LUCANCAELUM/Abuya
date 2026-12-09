import assert from "node:assert/strict";
import test from "node:test";
import { buildGitCommitGraph } from "../ide/src/language/gitGraph.js";
import { summarizeTelemetry } from "../ide/src/language/runtimeTelemetry.js";
import { computeAbuyaFoldingRanges } from "../ide/src/language/abuyaTheme.js";
import { collectProcessTreeMetrics } from "../src/ide/processMonitor.js";

test("Telemetry & Git 1: buildGitCommitGraph constructs lanes and parent edges cleanly", () => {
  const { nodes, laneCount } = buildGitCommitGraph([
    {
      hash: "aaaa1111",
      shortHash: "aaaa111",
      parents: ["bbbb2222", "cccc3333"],
      author: "Otieno",
      date: "2026-12-09",
      message: "Merge feature",
      refs: "HEAD -> main",
    },
    {
      hash: "bbbb2222",
      shortHash: "bbbb222",
      parents: ["dddd4444"],
      author: "Otieno",
      date: "2026-12-08",
      message: "Core fix",
      refs: "",
    },
    {
      hash: "cccc3333",
      shortHash: "cccc333",
      parents: ["dddd4444"],
      author: "Akinyi",
      date: "2026-12-08",
      message: "Feature Yath",
      refs: "feat/yath",
    },
    {
      hash: "dddd4444",
      shortHash: "dddd444",
      parents: [],
      author: "Otieno",
      date: "2026-12-07",
      message: "Initial commit",
      refs: "",
    },
  ]);

  assert.equal(nodes.length, 4);
  assert.ok(laneCount >= 2);
  assert.equal(nodes[0].edges.length, 2);
  assert.notEqual(nodes[1].lane, nodes[2].lane);
});

test("Telemetry & Git 2: summarizeTelemetry aggregates CPU% and RSS MB correctly", () => {
  const empty = summarizeTelemetry([]);
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.peakCpuPercent, 0);

  const summary = summarizeTelemetry([
    { timestampMs: 1000, elapsedMs: 10, cpuPercent: 12.4, rssBytes: 18 * 1024 * 1024, rssMb: 18, processCount: 1 },
    { timestampMs: 1060, elapsedMs: 70, cpuPercent: 45.6, rssBytes: 24 * 1024 * 1024, rssMb: 24, processCount: 2 },
  ]);
  assert.equal(summary.sampleCount, 2);
  assert.equal(summary.peakCpuPercent, 45.6);
  assert.equal(summary.avgCpuPercent, 29);
  assert.equal(summary.peakRssMb, 24);
  assert.equal(summary.latestRssMb, 24);
  assert.equal(summary.durationMs, 70);
});

test("Telemetry & Git 3: collectProcessTreeMetrics samples current Node process metrics", () => {
  const snap = collectProcessTreeMetrics(process.pid);
  assert.ok(snap !== null);
  assert.ok(snap.rssBytes > 1024 * 1024, "Expected real RSS > 1 MB");
  assert.ok(snap.processCount >= 1);
});

test("Editor 4: computeAbuyaFoldingRanges detects functions, loops, and conditional blocks", () => {
  const lines = [
    "tich soma(n: Namba64) -> Namba64 !{ler} {",
    "    ka n moloyo 0 {",
    "        kinde n moloyo 1 {",
    "            n = n - 1;",
    "        }",
    "    }",
    "    dok n;",
    "}",
  ];
  const fakeModel = {
    getLineCount: () => lines.length,
    getLineContent: (ln: number) => lines[ln - 1] ?? "",
  } as unknown as Parameters<typeof computeAbuyaFoldingRanges>[0];
  const fakeMonaco = {
    languages: {
      FoldingRangeKind: { Comment: 1, Region: 3 },
    },
  } as unknown as Parameters<typeof computeAbuyaFoldingRanges>[1];

  const ranges = computeAbuyaFoldingRanges(fakeModel, fakeMonaco);
  assert.equal(ranges.length, 3);
  assert.deepEqual(
    ranges.map((r) => [r.start, r.end]),
    [
      [3, 5],
      [2, 6],
      [1, 8],
    ],
  );
});
