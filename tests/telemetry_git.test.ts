import test from "node:test";
import assert from "node:assert/strict";
import {
  appendTelemetrySample,
  buildSparklineGeometry,
  computeTelemetryStats,
  parseProcStatSnapshot,
} from "../ide/src/language/runtimeTelemetry";
import {
  computeCommitGraphLayout,
  parseGitDiffTreeLines,
  parseGitLogLines,
} from "../ide/src/language/gitGraph";
import {
  aggregateProcessSamples,
  parseBackendDiffTree,
  parseBackendGitLog,
  parseLinuxProcStat,
} from "../src/ide/processMonitor";

test("parseProcStatSnapshot parses Linux /proc/<pid>/stat and statm cleanly", () => {
  const sampleStat =
    "12345 (node worker) R 1 12345 12345 0 -1 4194304 100 0 0 0 25 10 0 0 20 0 4 0 50000 900000000 12800 18446744073709551615";
  const sampleStatm = "200000 12800 0 0 0 0 0";
  const snap = parseProcStatSnapshot(sampleStat, sampleStatm, 4096, 100);
  assert.ok(snap);
  assert.equal(snap.utimeMs, 250);
  assert.equal(snap.stimeMs, 100);
  assert.equal(snap.cpuTimeMs, 350);
  assert.equal(snap.memoryMb, 50);
});

test("buildSparklineGeometry produces valid SVG line & area paths for 0, 1, and multiple points", () => {
  const empty = buildSparklineGeometry([], 200, 48);
  assert.equal(empty.linePath, "");
  assert.equal(empty.points.length, 0);

  const single = buildSparklineGeometry([42.5], 200, 48);
  assert.equal(single.points.length, 1);
  assert.ok(single.linePath.startsWith("M "));
  assert.ok(single.areaPath.endsWith("Z"));

  const multi = buildSparklineGeometry([10, 30, 20, 40], 200, 48);
  assert.equal(multi.min, 10);
  assert.equal(multi.max, 40);
  assert.equal(multi.avg, 25);
  assert.equal(multi.latest, 40);
  assert.equal(multi.points.length, 4);
  assert.ok(multi.points[3].y < multi.points[0].y); // Higher value -> smaller SVG y
});

test("appendTelemetrySample trims rolling window and computeTelemetryStats summarizes peak & latest", () => {
  let samples = [] as ReturnType<typeof appendTelemetrySample>;
  for (let i = 1; i <= 6; i++) {
    samples = appendTelemetrySample(
      samples,
      {
        id: i,
        runId: "r1",
        timestampMs: i * 100,
        elapsedMs: i * 50,
        memoryMb: 40 + i * 2,
        cpuTimeMs: i * 30,
        cpuPercent: 15 + i * 5,
        command: "ring",
        filePath: "main.aby",
        active: i < 6,
      },
      4,
    );
  }
  assert.equal(samples.length, 4);
  const stats = computeTelemetryStats(samples);
  assert.equal(stats.currentMemoryMb, 52);
  assert.equal(stats.peakMemoryMb, 52);
  assert.equal(stats.currentCpuMs, 180);
  assert.equal(stats.peakCpuPercent, 45);
});

test("parseGitLogLines and computeCommitGraphLayout compute multi-branch DAG lanes and edges", () => {
  const raw = [
    "aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111\x1fbbbb2222bbbb2222bbbb2222bbbb2222bbbb2222 cccc3333cccc3333cccc3333cccc3333cccc3333\x1fByron\x1f2026-12-08T10:00:00Z\x1fHEAD -> main\x1fMerge feature/jit",
    "cccc3333cccc3333cccc3333cccc3333cccc3333\x1fdddd4444dddd4444dddd4444dddd4444dddd4444\x1fByron\x1f2026-12-08T09:30:00Z\x1ffeature/jit\x1fAdd JIT pass",
    "bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222\x1fdddd4444dddd4444dddd4444dddd4444dddd4444\x1fByron\x1f2026-12-08T09:15:00Z\x1f\x1fUpdate docs",
    "dddd4444dddd4444dddd4444dddd4444dddd4444\x1f\x1fByron\x1f2026-12-08T09:00:00Z\x1f\x1fInitial commit",
  ].join("\n");

  const commits = parseGitLogLines(raw);
  assert.equal(commits.length, 4);
  assert.equal(commits[0].parents.length, 2);
  assert.deepEqual(commits[0].refs, ["HEAD -> main"]);

  const layout = computeCommitGraphLayout(commits);
  assert.equal(layout.rows.length, 4);
  assert.ok(layout.maxLanes >= 2);
  assert.ok(layout.edges.some((e) => e.isMerge));
});

test("parseGitDiffTreeLines parses added, modified, deleted, and renamed files", () => {
  const raw = ["A\tsrc/new.aby", "M\tAbuya.toml", "D\told.txt", "R100\ta.aby\tb.aby"].join("\n");
  const files = parseGitDiffTreeLines(raw);
  assert.deepEqual(files, [
    { status: "A", path: "src/new.aby" },
    { status: "M", path: "Abuya.toml" },
    { status: "D", path: "old.txt" },
    { status: "R", oldPath: "a.aby", path: "b.aby" },
  ]);
});

test("backend processMonitor parses Linux stat, git log, and numstat diff-tree", () => {
  const procSnap = parseLinuxProcStat(
    "42 (abuya) S 1 1 1 0 -1 0 0 0 0 0 12 8 0 0 20 0 1 0 100 102400 2560 0",
    "10000 2560 0 0 0 0 0",
    4096,
    100,
  );
  assert.ok(procSnap);
  assert.equal(procSnap.cpuTimeMs, 200);
  assert.equal(procSnap.memoryMb, 10);

  const commits = parseBackendGitLog("0123abcd0123abcd\x1f\x1fDev\x1f2026-12-08T11:00:00Z\x1fHEAD -> main\x1fInit");
  assert.equal(commits.length, 1);
  assert.equal(commits[0].shortHash, "0123abc");

  const diffFiles = parseBackendDiffTree("M\texamples/main.aby", "5\t2\texamples/main.aby");
  assert.deepEqual(diffFiles, [
    { status: "M", path: "examples/main.aby", additions: 5, deletions: 2 },
  ]);

  const agg = aggregateProcessSamples([
    { utimeMs: 10, stimeMs: 5, cpuTimeMs: 15, memoryMb: 24.5 },
    null,
    { utimeMs: 30, stimeMs: 10, cpuTimeMs: 40, memoryMb: 81.25 },
  ]);
  assert.deepEqual(agg, {
    utimeMs: 40,
    stimeMs: 15,
    cpuTimeMs: 55,
    memoryMb: 105.75,
  });
});

