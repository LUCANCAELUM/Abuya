// Sample Abuya Studio Plugin (Sandboxed Extension Host API)
// Loaded from ~/.abuya-ide/plugins/sample-complexity-lens/index.js

function analyzeSource(source) {
  const lines = source.split(/\r?\n/);
  const fnMatches = source.match(/\b(tich|miyo|function)\s+[\p{L}_][\p{L}\p{N}_]*/gu) || [];
  const ownedMoves = (source.match(/\^[A-Za-z_]/g) || []).length;
  const exclusiveBorrows = (source.match(/&![A-Za-z_]/g) || []).length;
  const sharedBorrows = (source.match(/&(?!\s*!)[A-Za-z_]/g) || []).length;
  const branches = (source.match(/\b(nyiso|ka|to|kinde|kuom|pimo)\b/g) || []).length;
  const effects = source.match(/!\{[^}]*\}/g) || [];

  return {
    lineCount: lines.length,
    functions: fnMatches.length,
    cyclomaticEstimate: 1 + branches,
    ownedMoves,
    sharedBorrows,
    exclusiveBorrows,
    effectAnnotations: effects,
  };
}

export function activate(api) {
  let lastAudit = null;

  const updateSidebar = (source, filePath) => {
    const metrics = analyzeSource(source || "");
    lastAudit = { filePath, ...metrics, updatedAt: new Date().toLocaleTimeString() };
    api.updatePanel("complexity-audit", {
      summary: `Audited ${filePath || "untitled.aby"} at ${lastAudit.updatedAt}`,
      items: [
        { label: "Functions / Coroutines", value: String(metrics.functions) },
        { label: "Cyclomatic Complexity", value: String(metrics.cyclomaticEstimate) },
        { label: "Ownership Moves (^)", value: String(metrics.ownedMoves) },
        { label: "Shared Borrows (&)", value: String(metrics.sharedBorrows) },
        { label: "Exclusive Borrows (&!)", value: String(metrics.exclusiveBorrows) },
        {
          label: "Declared Effects",
          value: metrics.effectAnnotations.length > 0 ? metrics.effectAnnotations.join(" ") : "none",
        },
      ],
    });
  };

  api.registerTheme({
    id: "lolwe-dusk",
    label: "Lolwe Dusk (Plugin Theme)",
    monacoTheme: "abuya-lolwe-dusk",
  });

  api.registerSidebarPanel({
    id: "complexity-audit",
    title: "Ownership & Complexity Audit",
    description: "Live analysis contributed by sample-complexity-lens plugin.",
  });

  api.registerCommand({
    id: "sample.auditCurrentFile",
    title: "Abuya Audit: Inspect Ownership & Complexity",
    category: "Plugin",
    run: (ctx) => {
      updateSidebar(ctx.activeContent, ctx.activeFilePath);
      api.notify(
        `Audit complete for ${ctx.activeFilePath ?? "buffer"}: complexity ${lastAudit?.cyclomaticEstimate ?? 1}, ^ moves: ${lastAudit?.ownedMoves ?? 0}`
      );
      api.openSidebarPanel("complexity-audit");
    },
  });

  api.onBeforeCompile(({ filePath, code }) => {
    updateSidebar(code, filePath);
    if (/\bunsafe\b|\bketh\b/.test(code) && /!\{[^}]*(unsafe|keth)/.test(code)) {
      return {
        diagnostics: [
          {
            line: 1,
            col: 1,
            code: "W_PLUGIN_UNSAFE",
            severity: "warning",
            message: "Plugin audit: !{unsafe} capability block detected in file.",
          },
        ],
      };
    }
    return { diagnostics: [] };
  });

  api.onDidSave(({ filePath, code }) => {
    updateSidebar(code, filePath);
    api.log(`onDidSave hook processed ${filePath} (${code.length} bytes)`);
  });
}
