test("21. Copy Propagation eliminates redundant register-to-register moves and DOT export serializes CFG with phi nodes", () => {
  const source = `
function test_copy_prop(cond: Bool) -> I64 !{pure} {
    chwech x: I64 = 42;
    chwech y: I64 = x; // redundant copy
    chwech z: I64 = y; // redundant chained copy
    chwech w: I64 = z + 1;
    nyiso cond {
        w = w + 10;
    } to {
        w = w + 20;
    }
    dwoko w;
}
`;
  const { tokens } = tokenizeAbuya(source);
  const { program } = new AbuyaParser(tokens).parseProgram();
  const rawSsa = lowerAstToSsa(program);
  const optimizedSsa = optimizeAbuyaSsa(rawSsa);

  assert.ok(
    (optimizedSsa.stats.copyPropagationsEliminated ?? 0) > 0,
    "Copy propagation must eliminate redundant register-to-register moves",
  );

  const dotOutput = renderSsaGraphDot(optimizedSsa);
  assert.ok(dotOutput.includes("digraph AbuyaSSA"));
  assert.ok(dotOutput.includes("test_copy_prop"));
  assert.ok(dotOutput.includes("phi"));
});
