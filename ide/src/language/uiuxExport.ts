import type { UiUxPreviewData } from "../components/PlaygroundAndBioPanel";

export type ComponentKind =
  | "navbar"
  | "hero"
  | "stats"
  | "features"
  | "form"
  | "table"
  | "footer";

export interface CanvasComponentItem {
  id: string;
  kind: ComponentKind;
  label: string;
  variant: "primary" | "secondary" | "accent" | "minimal";
  title: string;
  description: string;
  badge?: string;
  actionText?: string;
}

export interface ComponentTemplate {
  kind: ComponentKind;
  label: string;
  variant: CanvasComponentItem["variant"];
  title: string;
  description: string;
  badge?: string;
  actionText?: string;
}

export const BUILTIN_UI_LIBRARY: ComponentTemplate[] = [
  {
    kind: "navbar",
    label: "Header Navigation",
    variant: "primary",
    title: "Abuya App",
    description: "Overview · Documentation · Yath Bio · Design System",
    badge: "v1.0.0",
    actionText: "Launch Studio",
  },
  {
    kind: "hero",
    label: "Hero Showcase",
    variant: "accent",
    title: "Build Native High-Performance Dholuo Apps",
    description:
      "Direct compilation to register-based bytecode, C99 native runtime, and WebAssembly with zero memory overhead.",
    badge: "100% Pure Dholuo",
    actionText: "Chak Tich (Get Started)",
  },
  {
    kind: "stats",
    label: "Metric Cards",
    variant: "primary",
    title: "System Performance Metrics",
    description: "Live CPU & heap execution efficiency across backends",
    badge: "Realtime",
  },
  {
    kind: "features",
    label: "Feature Grid",
    variant: "secondary",
    title: "Engine Highlights",
    description: "SSA optimization, capability-enforced sandbox, and lossless CST",
  },
  {
    kind: "form",
    label: "Interactive Form",
    variant: "primary",
    title: "Register Abuya Module",
    description: "Configure package metadata, effects capability, and exported symbols.",
    actionText: "Ket Kido (Submit)",
  },
  {
    kind: "table",
    label: "Data Matrix",
    variant: "minimal",
    title: "Sequence Mutation Register",
    description: "FASTA sequence alignments, conservation scores, and GC content",
  },
  {
    kind: "footer",
    label: "Footer Bar",
    variant: "minimal",
    title: "Abuya Language Foundation",
    description: "Licensed under MIT · Dholuo First Architecture",
    badge: "2026",
  },
];

export function generateTailwindHtml(
  uiux: UiUxPreviewData | null,
  canvasComponents: CanvasComponentItem[],
  options: { fullDocument?: boolean; appName?: string } = {}
): string {
  const { fullDocument = false, appName = "Abuya UI Application" } = options;

  // Extract color tokens if provided
  const bgToken = uiux?.tokens.find(
    (t) => t.category === "color" && (t.name.includes("bg") || t.role === "surface-bg")
  )?.value || "#0A0D12";
  const fgToken = uiux?.tokens.find(
    (t) => t.category === "color" && (t.name.includes("fg") || t.role === "ink-fg")
  )?.value || "#E2E8F0";
  const accentToken = uiux?.tokens.find(
    (t) => t.category === "color" && (t.name.includes("accent") || t.name.includes("primary") || t.role === "brand-accent")
  )?.value || "#2DD4BF";

  const componentsHtml = canvasComponents
    .map((c) => renderComponentSnippet(c, { bg: bgToken, fg: fgToken, accent: accentToken }))
    .join("\n\n");

  if (!fullDocument) {
    return componentsHtml;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(appName)}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    :root {
      --abuya-bg: ${bgToken};
      --abuya-fg: ${fgToken};
      --abuya-accent: ${accentToken};
    }
  </style>
</head>
<body class="min-h-screen bg-[var(--abuya-bg)] text-[var(--abuya-fg)] font-sans antialiased selection:bg-[var(--abuya-accent)] selection:text-black">
  <div class="flex flex-col min-h-screen">
${componentsHtml}
  </div>
</body>
</html>`;
}

function renderComponentSnippet(
  item: CanvasComponentItem,
  colors: { bg: string; fg: string; accent: string }
): string {
  switch (item.kind) {
    case "navbar":
      return `    <!-- Navbar: ${escapeHtml(item.title)} -->
    <header class="sticky top-0 z-40 w-full border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md px-4 py-3 sm:px-6">
      <div class="mx-auto flex max-w-7xl items-center justify-between">
        <div class="flex items-center gap-3">
          <div class="flex h-8 w-8 items-center justify-center rounded-lg bg-[${colors.accent}]/15 border border-[${colors.accent}]/40 font-mono text-xs font-bold text-[${colors.accent}]">
            AB
          </div>
          <span class="font-bold text-sm sm:text-base text-slate-100">${escapeHtml(item.title)}</span>
          ${
            item.badge
              ? `<span class="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">${escapeHtml(
                  item.badge
                )}</span>`
              : ""
          }
        </div>
        <nav class="hidden md:flex items-center gap-6 text-xs text-slate-300">
          ${item.description
            .split("·")
            .map((link) => `<a href="#" class="hover:text-[${colors.accent}] transition">${escapeHtml(link.trim())}</a>`)
            .join("\n          ")}
        </nav>
        <div class="flex items-center gap-2">
          <button type="button" class="rounded-lg bg-[${colors.accent}] px-3 py-1.5 text-xs font-semibold text-slate-950 hover:opacity-90 transition shadow-sm">
            ${escapeHtml(item.actionText || "Action")}
          </button>
        </div>
      </div>
    </header>`;

    case "hero":
      return `    <!-- Hero Section -->
    <section class="relative overflow-hidden px-4 py-16 sm:px-6 sm:py-24 text-center">
      <div class="mx-auto max-w-4xl space-y-5">
        ${
          item.badge
            ? `<div class="inline-flex items-center gap-2 rounded-full border border-[${colors.accent}]/30 bg-[${colors.accent}]/10 px-3 py-1 text-xs font-medium text-[${colors.accent}]">
          <span class="inline-block h-1.5 w-1.5 rounded-full bg-[${colors.accent}]"></span>
          ${escapeHtml(item.badge)}
        </div>`
            : ""
        }
        <h1 class="text-3xl font-extrabold tracking-tight sm:text-5xl text-slate-100">
          ${escapeHtml(item.title)}
        </h1>
        <p class="mx-auto max-w-2xl text-sm sm:text-base text-slate-400">
          ${escapeHtml(item.description)}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button type="button" class="rounded-lg bg-[${colors.accent}] px-5 py-2.5 text-xs sm:text-sm font-semibold text-slate-950 hover:opacity-95 transition">
            ${escapeHtml(item.actionText || "Get Started")}
          </button>
          <button type="button" class="rounded-lg border border-slate-700 bg-slate-900/60 px-5 py-2.5 text-xs sm:text-sm font-medium text-slate-200 hover:border-slate-500 transition">
            View Specification
          </button>
        </div>
      </div>
    </section>`;

    case "stats":
      return `    <!-- Metric Stats Section -->
    <section class="mx-auto max-w-7xl px-4 py-8 sm:px-6 w-full">
      <div class="mb-4">
        <h2 class="text-base font-bold text-slate-100">${escapeHtml(item.title)}</h2>
        <p class="text-xs text-slate-400">${escapeHtml(item.description)}</p>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-1">
          <div class="text-[11px] font-medium text-slate-400 uppercase tracking-wide">Execution Latency</div>
          <div class="text-2xl font-bold font-mono text-[${colors.accent}]">0.82 ms</div>
          <div class="text-[10px] text-emerald-400">↑ 42% faster than AST interpreter</div>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-1">
          <div class="text-[11px] font-medium text-slate-400 uppercase tracking-wide">Memory Footprint</div>
          <div class="text-2xl font-bold font-mono text-slate-100">14.6 MB</div>
          <div class="text-[10px] text-slate-400">Zero GC pause overhead</div>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-1">
          <div class="text-[11px] font-medium text-slate-400 uppercase tracking-wide">Conformance Score</div>
          <div class="text-2xl font-bold font-mono text-emerald-400">100%</div>
          <div class="text-[10px] text-slate-400">38/38 unit test suites passing</div>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-1">
          <div class="text-[11px] font-medium text-slate-400 uppercase tracking-wide">WASM Binary Size</div>
          <div class="text-2xl font-bold font-mono text-sky-400">48.2 KB</div>
          <div class="text-[10px] text-slate-400">Standalone browser deployment</div>
        </div>
      </div>
    </section>`;

    case "features":
      return `    <!-- Feature Cards Section -->
    <section class="mx-auto max-w-7xl px-4 py-8 sm:px-6 w-full">
      <div class="mb-6 space-y-1 text-center sm:text-left">
        <h2 class="text-xl font-bold text-slate-100">${escapeHtml(item.title)}</h2>
        <p class="text-xs text-slate-400">${escapeHtml(item.description)}</p>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div class="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-2 hover:border-slate-700 transition">
          <div class="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[${colors.accent}]/10 text-[${colors.accent}] font-mono text-xs font-bold">
            01
          </div>
          <h3 class="text-sm font-semibold text-slate-100">SSA Mid-Level IR</h3>
          <p class="text-xs text-slate-400">Deterministic basic blocks, capability analysis, and dead-code elimination.</p>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-2 hover:border-slate-700 transition">
          <div class="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[${colors.accent}]/10 text-[${colors.accent}] font-mono text-xs font-bold">
            02
          </div>
          <h3 class="text-sm font-semibold text-slate-100">C99 Native Runtime</h3>
          <p class="text-xs text-slate-400">Direct code generation linking with libc, arena allocators, and hardware threads.</p>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-2 hover:border-slate-700 transition">
          <div class="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[${colors.accent}]/10 text-[${colors.accent}] font-mono text-xs font-bold">
            03
          </div>
          <h3 class="text-sm font-semibold text-slate-100">Yath Bioinformatics</h3>
          <p class="text-xs text-slate-400">Built-in FASTA sequence analysis, dotplot synteny matrices, and phylogenetic Newick trees.</p>
        </div>
      </div>
    </section>`;

    case "form":
      return `    <!-- Form Section -->
    <section class="mx-auto max-w-xl px-4 py-8 sm:px-6 w-full">
      <div class="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl space-y-4">
        <div>
          <h2 class="text-base font-bold text-slate-100">${escapeHtml(item.title)}</h2>
          <p class="text-xs text-slate-400">${escapeHtml(item.description)}</p>
        </div>
        <form class="space-y-3" onsubmit="event.preventDefault();">
          <div>
            <label class="block text-xs font-medium text-slate-300 mb-1">Module Name (Nying)</label>
            <input type="text" placeholder="e.g. math_kit" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:border-[${colors.accent}] focus:outline-none" />
          </div>
          <div>
            <label class="block text-xs font-medium text-slate-300 mb-1">Declared Effects (Nyar)</label>
            <input type="text" placeholder="!{ler, nyis, neno}" class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:border-[${colors.accent}] focus:outline-none" />
          </div>
          <button type="submit" class="w-full rounded-lg bg-[${colors.accent}] py-2 text-xs font-semibold text-slate-950 hover:opacity-90 transition">
            ${escapeHtml(item.actionText || "Submit")}
          </button>
        </form>
      </div>
    </section>`;

    case "table":
      return `    <!-- Data Table Section -->
    <section class="mx-auto max-w-7xl px-4 py-8 sm:px-6 w-full">
      <div class="mb-3">
        <h2 class="text-base font-bold text-slate-100">${escapeHtml(item.title)}</h2>
        <p class="text-xs text-slate-400">${escapeHtml(item.description)}</p>
      </div>
      <div class="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/30">
        <table class="w-full text-left font-mono text-xs">
          <thead class="border-b border-slate-800 bg-slate-900/80 text-slate-400">
            <tr>
              <th class="px-4 py-2.5 font-medium">Record ID</th>
              <th class="px-4 py-2.5 font-medium">Nucleotide Length</th>
              <th class="px-4 py-2.5 font-medium">GC Ratio</th>
              <th class="px-4 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/60 text-slate-300">
            <tr class="hover:bg-slate-800/20">
              <td class="px-4 py-2 text-[${colors.accent}]">SEQ_ABU_01</td>
              <td class="px-4 py-2">1,248 bp</td>
              <td class="px-4 py-2">54.2%</td>
              <td class="px-4 py-2"><span class="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400">Validated</span></td>
            </tr>
            <tr class="hover:bg-slate-800/20">
              <td class="px-4 py-2 text-[${colors.accent}]">SEQ_ABU_02</td>
              <td class="px-4 py-2">1,248 bp</td>
              <td class="px-4 py-2">52.9%</td>
              <td class="px-4 py-2"><span class="rounded bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-400">Aligned</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>`;

    case "footer":
      return `    <!-- Footer Section -->
    <footer class="mt-auto border-t border-slate-800 bg-slate-950 px-4 py-6 sm:px-6">
      <div class="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
        <div class="flex items-center gap-2">
          <span class="font-bold text-slate-200">${escapeHtml(item.title)}</span>
          <span>·</span>
          <span>${escapeHtml(item.description)}</span>
        </div>
        <div class="flex items-center gap-4 text-slate-400 font-mono text-[11px]">
          <span>${escapeHtml(item.badge || "2026")}</span>
          <a href="#" class="hover:text-[${colors.accent}]">GitHub</a>
          <a href="#" class="hover:text-[${colors.accent}]">Docs</a>
        </div>
      </div>
    </footer>`;
  }
}

export function generateAbuyaCodeSnippet(canvasComponents: CanvasComponentItem[]): string {
  const lines: string[] = [
    `// Auto-generated Abuya UI/UX Blueprint`,
    `// Mwandiko mar kido mag neno (UI)`,
    `tich __main__() -> Namba64 !{ler, nyis, neno} {`,
    `    // Setup base color tokens and audit`,
    `    chwech rangkiti: Wacho = ui_rangi_kit("#0A0D12", "#E2E8F0", "#2DD4BF");`,
    `    chwech g_grid: Wacho = ui_grid("wireframe_main", 12, 16, "desktop");`,
    ``,
  ];

  for (const item of canvasComponents) {
    lines.push(
      `    ui_component("${item.id}", "${item.kind}", "${item.variant}", "${escapeStringLiteral(
        item.title
      )}");`
    );
  }

  lines.push(``);
  lines.push(`    chwech a11y: Namba64 = ui_a11y_score();`);
  lines.push(`    nyis "Abuya UI Canvas Generated with A11y Score: ";`);
  lines.push(`    nyis a11y;`);
  lines.push(`    dok 0;`);
  lines.push(`}`);

  return lines.join("\n");
}

export function downloadTailwindHtmlFile(html: string, filename = "abuya-ui-prototype.html"): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeStringLiteral(str: string): string {
  return str.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
