import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { compileAndRunAbuya } from "../src/abuya/lang/pkg.js";
import { computeGenomicDotplot, reverseComplementSeq } from "../ide/src/language/bioDotplot.js";

test("Bio 1: FASTA parsing, GC%, RNA transcription, reverse complement, and nucleotide substitution scan", () => {
  const source = `
tich __main__() -> Namba64 !{ler, lok, nyis, yath} {
    ket fasta: Wach = ">SeqA Ref\\nATGCGATCGATAG\\n>SeqB Alt\\nATGCGATCAATAG\\n";
    ket recs: Chan = som_FASTA(fasta);
    ket count: Namba64 = yath_fasta_kwan(recs);
    ket id0: Wach = yath_fasta_nying(recs, 0);
    ket seq0: Wach = yath_fasta_sura(recs, 0);
    ket seq1: Wach = yath_fasta_sura(recs, 1);

    ket counts: KarLoko = yath_kwan_base(seq0);
    ket gc: Ratong64 = yath_gc(seq0);
    ket rna: Wach = yath_lok_rna(seq0);
    ket rc: Wach = yath_kien_dna(seq0);
    ket diffs: Chan = yath_pimo_nuk(seq0, seq1);

    nyis "ID:", id0, "Count:", count, "GC:", gc, "RNA:", rna, "RC:", rc, "Diffs:", kwan(diffs);
    nyis "Base A:", counts["A"], "G:", counts["G"];
    dok kwan(diffs);
}
`;
  const res = compileAndRunAbuya(source, {
    capabilities: ["ler", "lok", "nyis", "yath"],
  });
  assert.equal(res.ok, true, `Failed: ${JSON.stringify(res.semanticDiagnostics)} / ${res.execution?.error}`);
  assert.equal(res.execution?.returnValue.kind, "Int");
  if (res.execution?.returnValue.kind === "Int") {
    assert.equal(res.execution.returnValue.value, 1n);
  }
  const out = res.execution?.stdout.join("\n") ?? "";
  assert.ok(out.includes("ID: SeqA"));
  assert.ok(out.includes("RNA: AUGCGAUCGAUAG"));
  assert.ok(out.includes("RC: CTATCGATCGCAT"));
  assert.ok(out.includes("Diffs: 1"));

  const bio = res.execution?.appPreview.bio;
  assert.ok(bio);
  assert.equal(bio.sequences.length, 2);
  assert.equal(bio.sequences[0].id, "SeqA");
  assert.equal(bio.variants.length, 1);
  assert.equal(bio.variants[0].position, 9);
  assert.equal(bio.variants[0].refBase, "G");
  assert.equal(bio.variants[0].altBase, "A");
  assert.equal(bio.variants[0].transition, true);
});

test("Bio 2: Pairwise p-distance matrix, alignment conservation, Neighbor-Joining Newick, and yath_analyze_fasta", () => {
  const source = `
tich __main__() -> Namba64 !{ler, nyis, yath} {
    ket fasta: Wach = ">T1\\nAAAAACCCCC\\n>T2\\nAAAAACCCCT\\n>T3\\nAAAATTTTTT\\n>T4\\nTTTTTTTTTT\\n";
    ket tree: Wach = yath_analyze_fasta(fasta);
    ket p01: Ratong64 = pim_bor("AAAAACCCCC", "AAAAACCCCT");
    nyis "p01:", p01, "Newick:", tree;
    dok 1;
}
`;
  const res = compileAndRunAbuya(source, {
    capabilities: ["ler", "nyis", "yath"],
  });
  assert.equal(res.ok, true, `Failed: ${JSON.stringify(res.semanticDiagnostics)} / ${res.execution?.error}`);
  const out = res.execution?.stdout.join("\n") ?? "";
  assert.ok(out.includes("p01: 0.1"));
  assert.ok(out.includes("T1:") && out.includes("T4:"));

  const bio = res.execution?.appPreview.bio;
  assert.ok(bio);
  assert.equal(bio.sequences.length, 4);
  assert.ok(bio.alignment);
  assert.equal(bio.alignment.consensus.length, 10);
  assert.ok(bio.distanceMatrix);
  assert.equal(bio.distanceMatrix.values.length, 4);
  assert.equal(bio.distanceMatrix.values[0][1], 0.1);
  assert.ok(bio.newickTree.endsWith(";"));
});

test("Bio 3: examples/yath_nech.aby runs end-to-end with complete AppPreview bio artifacts", () => {
  const src = fs.readFileSync(path.resolve("examples/yath_nech.aby"), "utf8");
  const res = compileAndRunAbuya(src, {
    capabilities: ["ler", "lok", "nyis", "yath"],
  });
  assert.equal(res.ok, true, `yath_nech.aby failed: ${JSON.stringify(res.semanticDiagnostics)} / ${res.execution?.error}`);
  assert.equal(res.execution?.appPreview.bio.sequences.length, 4);
  assert.ok((res.execution?.appPreview.bio.variants.length ?? 0) >= 1);
  assert.ok(res.execution?.appPreview.bio.distanceMatrix);
  assert.ok(res.execution?.appPreview.bio.newickTree.includes("Sura_01_Ref"));
});

test("Bio 4: Bioinformatics functions enforce !{yath} capability at semantic/runtime boundary", () => {
  const source = `
tich __main__() -> Namba64 !{ler, nyis} {
    ket gc: Ratong64 = yath_gc("ATGC");
    nyis gc;
    dok 0;
}
`;
  const res = compileAndRunAbuya(source, {
    capabilities: ["ler", "nyis"],
  });
  assert.equal(res.ok, false, "Calling yath_gc without !{yath} capability must fail");
});

test("Bio 5: computeGenomicDotplot detects forward synteny, SNP breaks, and reverse-complement inversions", () => {
  const refSeq = "ATGGATTTATCTGCTCTTC";
  const varSeq = "ATGGATTTATGTGCTCTTC"; // SNP C->G at pos 11
  const exact = computeGenomicDotplot(refSeq, varSeq, {
    windowSize: 3,
    threshold: 3,
    includeReverseComplement: true,
  });

  assert.equal(exact.diagonalMismatches.length, 1);
  assert.equal(exact.diagonalMismatches[0].pos, 11);
  assert.equal(exact.longestForwardRun, 10);
  assert.ok(exact.identityPercent > 90 && exact.identityPercent < 100);
  assert.ok(exact.forwardPoints.some((p) => p.x === 0 && p.y === 0));

  const rc = reverseComplementSeq("ATGCGATCG");
  assert.equal(rc, "CGATCGCAT");
  const inv = computeGenomicDotplot("ATGCGATCG", rc, {
    windowSize: 3,
    threshold: 3,
    includeReverseComplement: true,
  });
  assert.ok(inv.reversePoints.length > 0, "Expected reverse-complement diagonal hits");
});
