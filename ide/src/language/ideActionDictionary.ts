/**
 * Dholuo IDE Action Dictionary (Buk mar Weche mag Tich e IDE)
 * Authoritative mapping of authentic Dholuo action terms to common IDE operations.
 * Examples requested:
 *  - 'rieko' -> 'refactor'
 *  - 'dok'   -> 'return'
 *  - 'nyis'  -> 'display'
 */

export interface IdeActionTerm {
  /** The authentic Dholuo root or verb */
  dholuo: string;
  /** Full verbal noun / infinitive in Dholuo */
  dholuoFull: string;
  /** English canonical action name */
  english: string;
  /** Short English description */
  description: string;
  /** Primary IDE Category */
  category: "Edit" | "File" | "View" | "Build" | "Run" | "Preferences" | "LSP" | "Workspace";
  /** Dholuo Category Name */
  categoryDholuo: string;
  /** Synonyms or related action terms */
  synonyms?: string[];
  /** Representative icon or badge indicator */
  glyph?: string;
}

export const IDE_ACTION_DICTIONARY: Record<string, IdeActionTerm> = {
  // Required core actions from user prompt
  refactor: {
    dholuo: "rieko",
    dholuoFull: "Rieko Chenro",
    english: "Refactor",
    description: "Intelligent code restructuring, symbol renaming, and auto-fix diagnostics",
    category: "Edit",
    categoryDholuo: "Los Ndiko",
    synonyms: ["auto-fix", "rewrite", "restructure", "clean"],
    glyph: "⚡",
  },
  return: {
    dholuo: "dok",
    dholuoFull: "Dok Chien",
    english: "Return",
    description: "Return to previous location, collapse multi-cursors, or step out",
    category: "Edit",
    categoryDholuo: "Los Ndiko",
    synonyms: ["back", "escape", "revert", "collapse"],
    glyph: "↩",
  },
  display: {
    dholuo: "nyis",
    dholuoFull: "Nyiso e Skrin",
    english: "Display",
    description: "Display AST, tokens, live compiler pipeline, and output consoles",
    category: "View",
    categoryDholuo: "Neno",
    synonyms: ["show", "reveal", "render", "output", "view"],
    glyph: "👁",
  },

  // Common IDE operations
  save: {
    dholuo: "kan",
    dholuoFull: "Kano Mwandu",
    english: "Save",
    description: "Persist document changes to workspace or disk storage",
    category: "File",
    categoryDholuo: "Fayil",
    synonyms: ["persist", "write", "store"],
    glyph: "💾",
  },
  open: {
    dholuo: "yaw",
    dholuoFull: "Yao Fayil",
    english: "Open",
    description: "Open source files, binary packages, archives, or workspaces",
    category: "File",
    categoryDholuo: "Fayil",
    synonyms: ["load", "read", "import"],
    glyph: "📂",
  },
  close: {
    dholuo: "lor",
    dholuoFull: "Loro Fayil",
    english: "Close",
    description: "Dismiss current tab, inspector drawer, or console panel",
    category: "View",
    categoryDholuo: "Neno",
    synonyms: ["dismiss", "hide", "exit"],
    glyph: "✕",
  },
  run: {
    dholuo: "ring",
    dholuoFull: "Ringo e VM",
    english: "Run",
    description: "Execute active Abuya code on the Register Virtual Machine",
    category: "Run",
    categoryDholuo: "Ringo",
    synonyms: ["execute", "start", "launch"],
    glyph: "▶",
  },
  build: {
    dholuo: "ger",
    dholuoFull: "Gero Mwandu",
    english: "Build",
    description: "Compile source into bytecode (.abyc), WebAssembly (WAT), or LLVM IR",
    category: "Build",
    categoryDholuo: "Gero",
    synonyms: ["compile", "assemble", "emit"],
    glyph: "⚙",
  },
  check: {
    dholuo: "rang",
    dholuoFull: "Rango Kido",
    english: "Check",
    description: "Validate types, morphological borrow rules, and effect capabilities",
    category: "Build",
    categoryDholuo: "Gero",
    synonyms: ["lint", "verify", "inspect", "audit"],
    glyph: "✓",
  },
  format: {
    dholuo: "los",
    dholuoFull: "Loso Maber",
    english: "Format",
    description: "Prettify indentation, spacing, and standardize pure Dholuo syntax",
    category: "Edit",
    categoryDholuo: "Los Ndiko",
    synonyms: ["beautify", "indent", "style"],
    glyph: "✨",
  },
  search: {
    dholuo: "many",
    dholuoFull: "Manyo Alwora",
    english: "Search",
    description: "Global symbol and text search across the entire workspace",
    category: "Workspace",
    categoryDholuo: "Alwora",
    synonyms: ["find", "lookup", "locate"],
    glyph: "🔍",
  },
  replace: {
    dholuo: "lok",
    dholuoFull: "Loko Ndiko",
    english: "Replace",
    description: "Transform occurrences of text or switch active configuration",
    category: "Edit",
    categoryDholuo: "Los Ndiko",
    synonyms: ["substitute", "swap", "toggle"],
    glyph: "⇄",
  },
  split: {
    dholuo: "pog",
    dholuoFull: "Pogo Skrin",
    english: "Split",
    description: "Split editor view horizontally or vertically for dual inspection",
    category: "View",
    categoryDholuo: "Neno",
    synonyms: ["divide", "dual-pane", "columns"],
    glyph: "◫",
  },
  connect: {
    dholuo: "tud",
    dholuoFull: "Tudo Tich",
    english: "Connect",
    description: "Establish or reconnect stdio JSON-RPC link to external Abuya LSP server",
    category: "LSP",
    categoryDholuo: "Tung' LSP",
    synonyms: ["link", "bind", "reconnect"],
    glyph: "🔗",
  },
  count: {
    dholuo: "kwan",
    dholuoFull: "Kwano Mwandu",
    english: "Count",
    description: "Calculate lines of code, live AST depth, and function metrics",
    category: "View",
    categoryDholuo: "Neno",
    synonyms: ["metrics", "measure", "tally"],
    glyph: "#",
  },
  visualize: {
    dholuo: "neno",
    dholuoFull: "Neno Yadh AST",
    english: "Visualize",
    description: "Interactive card visualization of the Abstract Syntax Tree (Neno)",
    category: "View",
    categoryDholuo: "Neno",
    synonyms: ["inspect", "graph", "cards", "ast-view"],
    glyph: "🎴",
  },
  settings: {
    dholuo: "chenro",
    dholuoFull: "Chenro mar Alwora",
    english: "Settings",
    description: "Configure keyboard shortcuts, custom AI endpoints, and IDE behaviors",
    category: "Preferences",
    categoryDholuo: "Chenro",
    synonyms: ["preferences", "config", "options"],
    glyph: "⌥",
  },
  theme: {
    dholuo: "kido",
    dholuoFull: "Kido mar Alwora",
    english: "Theme",
    description: "Switch color themes between Obsidian, Lolwe Dusk, and Daylight",
    category: "Preferences",
    categoryDholuo: "Chenro",
    synonyms: ["colors", "palette", "appearance"],
    glyph: "🎨",
  },
  learn: {
    dholuo: "puonj",
    dholuoFull: "Puonjruok Abuya",
    english: "Learn",
    description: "Browse curated interactive tutorials and Dholuo programming lessons",
    category: "Workspace",
    categoryDholuo: "Alwora",
    synonyms: ["education", "tutorials", "guide"],
    glyph: "📖",
  },
  playground: {
    dholuo: "tugo",
    dholuoFull: "Piny Tugo",
    english: "Playground",
    description: "Open isolated scratchpad for rapid experimentation and debugging",
    category: "Workspace",
    categoryDholuo: "Alwora",
    synonyms: ["scratchpad", "sandbox", "repl"],
    glyph: "🧪",
  },
};

/**
 * Resolves an action term from either its English action key or a Dholuo keyword.
 */
export function lookupIdeAction(query: string): IdeActionTerm | undefined {
  const q = query.trim().toLowerCase();
  // 1. Direct key match (e.g. 'refactor', 'return', 'display')
  if (IDE_ACTION_DICTIONARY[q]) return IDE_ACTION_DICTIONARY[q];

  // 2. Direct Dholuo match (e.g. 'rieko', 'dok', 'nyis', 'kan', 'ring')
  for (const term of Object.values(IDE_ACTION_DICTIONARY)) {
    if (
      term.dholuo.toLowerCase() === q ||
      term.dholuoFull.toLowerCase().includes(q) ||
      term.english.toLowerCase() === q ||
      term.synonyms?.some((s) => s.toLowerCase() === q)
    ) {
      return term;
    }
  }

  return undefined;
}

/**
 * Helper to infer the most appropriate Dholuo action for a given Command Palette ID and title.
 */
export function mapCommandToDholuoAction(cmdId: string, title: string): IdeActionTerm {
  const idLower = cmdId.toLowerCase();
  const titleLower = title.toLowerCase();

  if (idLower.includes("autofix") || idLower.includes("refactor") || titleLower.includes("auto-fix") || titleLower.includes("refactor")) {
    return IDE_ACTION_DICTIONARY.refactor;
  }
  if (idLower.includes("collapse") || idLower.includes("return") || titleLower.includes("collapse") || titleLower.includes("return")) {
    return IDE_ACTION_DICTIONARY.return;
  }
  if (idLower.includes("inspector") || idLower.includes("display") || idLower.includes("neno") || titleLower.includes("inspector") || titleLower.includes("display")) {
    return IDE_ACTION_DICTIONARY.display;
  }
  if (idLower.includes("save") || titleLower.includes("save")) {
    return IDE_ACTION_DICTIONARY.save;
  }
  if (idLower.includes("run") || titleLower.includes("run")) {
    return IDE_ACTION_DICTIONARY.run;
  }
  if (idLower.includes("build") || titleLower.includes("build")) {
    return IDE_ACTION_DICTIONARY.build;
  }
  if (idLower.includes("check") || titleLower.includes("check")) {
    return IDE_ACTION_DICTIONARY.check;
  }
  if (idLower.includes("format") || titleLower.includes("format")) {
    return IDE_ACTION_DICTIONARY.format;
  }
  if (idLower.includes("open") || titleLower.includes("open")) {
    return IDE_ACTION_DICTIONARY.open;
  }
  if (idLower.includes("split") || titleLower.includes("split")) {
    return IDE_ACTION_DICTIONARY.split;
  }
  if (idLower.includes("lsp") || idLower.includes("reconnect") || titleLower.includes("lsp")) {
    return IDE_ACTION_DICTIONARY.connect;
  }
  if (idLower.includes("settings") || titleLower.includes("settings")) {
    return IDE_ACTION_DICTIONARY.settings;
  }
  if (idLower.includes("theme") || titleLower.includes("theme")) {
    return IDE_ACTION_DICTIONARY.theme;
  }
  if (idLower.includes("education") || titleLower.includes("puonjruok")) {
    return IDE_ACTION_DICTIONARY.learn;
  }
  if (idLower.includes("playground") || titleLower.includes("playground")) {
    return IDE_ACTION_DICTIONARY.playground;
  }
  if (idLower.includes("search") || titleLower.includes("search")) {
    return IDE_ACTION_DICTIONARY.search;
  }

  // Fallback to display or generic action
  return IDE_ACTION_DICTIONARY.display;
}
