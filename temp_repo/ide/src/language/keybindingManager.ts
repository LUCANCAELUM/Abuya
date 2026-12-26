export type KeybindingCategory = "editing" | "debugging" | "navigation" | "panels" | "tools";

export interface KeybindingDef {
  id: string;
  label: string;
  dholuoLabel: string;
  category: KeybindingCategory;
  description: string;
  defaultKey: string;
  customKey?: string;
  scope?: "global" | "editor";
}

export const STORAGE_KEYBINDINGS_KEY = "abuya_studio_keybindings_v1";

export const DEFAULT_KEYBINDINGS: KeybindingDef[] = [
  // Editing
  {
    id: "file.save",
    label: "Save File",
    dholuoLabel: "Riti Mwandiko",
    category: "editing",
    description: "Save active source file to disk",
    defaultKey: "Ctrl+S",
    scope: "global",
  },
  {
    id: "edit.format",
    label: "Format Code",
    dholuoLabel: "Gwedo Ndiko",
    category: "editing",
    description: "Format active document using Abuya code formatter",
    defaultKey: "Shift+Alt+F",
    scope: "global",
  },
  {
    id: "file.quickOpen",
    label: "Quick Open File",
    dholuoLabel: "Yao Mapiyo",
    category: "editing",
    description: "Search and jump to any workspace file",
    defaultKey: "Ctrl+P",
    scope: "global",
  },
  {
    id: "workbench.commandPalette",
    label: "Command Palette",
    dholuoLabel: "Kano Chik",
    category: "editing",
    description: "Open the Abuya Studio command launcher",
    defaultKey: "Ctrl+Shift+P",
    scope: "global",
  },
  {
    id: "workbench.gotoLine",
    label: "Go to Line / Column",
    dholuoLabel: "Dhi e Lin",
    category: "editing",
    description: "Jump to a specific line number in active file",
    defaultKey: "Ctrl+G",
    scope: "global",
  },
  {
    id: "workbench.gotoSymbol",
    label: "Go to Symbol / Outline",
    dholuoLabel: "Dhi e Kido",
    category: "editing",
    description: "Jump to functions, types, and variables",
    defaultKey: "Ctrl+Shift+O",
    scope: "global",
  },

  // Debugging & Execution
  {
    id: "debug.run",
    label: "Run Program (Ring)",
    dholuoLabel: "Ring Tich",
    category: "debugging",
    description: "Compile and execute active program on Abuya Register VM",
    defaultKey: "F5",
    scope: "global",
  },
  {
    id: "debug.build",
    label: "Build Target (Ger)",
    dholuoLabel: "Ger Tich",
    category: "debugging",
    description: "Build target bytecode, C99 native, and WASM binaries",
    defaultKey: "Ctrl+Shift+B",
    scope: "global",
  },
  {
    id: "debug.stepOver",
    label: "Step Over (Kadhi)",
    dholuoLabel: "Kadhi",
    category: "debugging",
    description: "Step over next statement in runtime debugger",
    defaultKey: "F10",
    scope: "global",
  },
  {
    id: "debug.stepInto",
    label: "Step Into (Donji)",
    dholuoLabel: "Donji",
    category: "debugging",
    description: "Step into nested function call frame",
    defaultKey: "F11",
    scope: "global",
  },
  {
    id: "debug.stepOut",
    label: "Step Out (Wogi)",
    dholuoLabel: "Wogi",
    category: "debugging",
    description: "Step out to caller frame in call stack",
    defaultKey: "Shift+F11",
    scope: "global",
  },
  {
    id: "debug.toggleBreakpoint",
    label: "Toggle Breakpoint (Chuongi)",
    dholuoLabel: "Ket Chuongi",
    category: "debugging",
    description: "Add or remove execution breakpoint at current line",
    defaultKey: "F9",
    scope: "global",
  },
  {
    id: "debug.restart",
    label: "Restart Debug (Chaki Kendo)",
    dholuoLabel: "Chaki Kendo",
    category: "debugging",
    description: "Restart debugging from step 0",
    defaultKey: "Ctrl+Shift+F5",
    scope: "global",
  },

  // Workbench & Panels
  {
    id: "workbench.toggleZen",
    label: "Toggle Zen Mode",
    dholuoLabel: "Zen Loka",
    category: "panels",
    description: "Toggle distraction-free full-screen editor view",
    defaultKey: "Ctrl+K Z",
    scope: "global",
  },
  {
    id: "workbench.toggleSidebar",
    label: "Toggle Primary Sidebar",
    dholuoLabel: "Geng Bat",
    category: "panels",
    description: "Show or hide the explorer and activity sidebar",
    defaultKey: "Ctrl+B",
    scope: "global",
  },
  {
    id: "workbench.toggleConsole",
    label: "Toggle Bottom Console",
    dholuoLabel: "Geng Piny",
    category: "panels",
    description: "Toggle output, terminal, problems, and telemetry console",
    defaultKey: "Ctrl+J",
    scope: "global",
  },
  {
    id: "workbench.toggleInspector",
    label: "Toggle Pipeline Inspector",
    dholuoLabel: "Geng Neno",
    category: "panels",
    description: "Show or hide AST, SSA IR, WASM, and Runtime Inspector",
    defaultKey: "Ctrl+Shift+I",
    scope: "global",
  },

  // Tools & Domains
  {
    id: "view.yathBio",
    label: "Yath Bioinformatics View",
    dholuoLabel: "Yath Bio",
    category: "tools",
    description: "Open FASTA sequence alignments and genomic dotplot matrix",
    defaultKey: "Alt+Y",
    scope: "global",
  },
  {
    id: "view.uiux",
    label: "UI/UX Design & Prototyping",
    dholuoLabel: "Neno UI/UX",
    category: "tools",
    description: "Open component prototyping canvas and Tailwind exporter",
    defaultKey: "Alt+U",
    scope: "global",
  },
  {
    id: "view.playground",
    label: "Interactive Playground",
    dholuoLabel: "Tugo Sandbox",
    category: "tools",
    description: "Toggle full browser WASM and WebGPU playground mode",
    defaultKey: "Ctrl+`",
    scope: "global",
  },
];

export function getEffectiveKey(binding: KeybindingDef): string {
  return (binding.customKey ?? binding.defaultKey).trim();
}

export function loadKeybindings(): KeybindingDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYBINDINGS_KEY);
    if (!raw) return DEFAULT_KEYBINDINGS.map((b) => ({ ...b }));
    const saved = JSON.parse(raw) as Record<string, string>;
    return DEFAULT_KEYBINDINGS.map((def) => {
      if (typeof saved[def.id] === "string" && saved[def.id].trim().length > 0) {
        return { ...def, customKey: saved[def.id].trim() };
      }
      return { ...def };
    });
  } catch {
    return DEFAULT_KEYBINDINGS.map((b) => ({ ...b }));
  }
}

export function saveKeybindings(bindings: KeybindingDef[]): void {
  try {
    const map: Record<string, string> = {};
    for (const b of bindings) {
      if (b.customKey && b.customKey.trim() !== b.defaultKey.trim()) {
        map[b.id] = b.customKey.trim();
      }
    }
    localStorage.setItem(STORAGE_KEYBINDINGS_KEY, JSON.stringify(map));
  } catch {
    // ignore localStorage quota errors
  }
}

export function resetAllKeybindings(): KeybindingDef[] {
  try {
    localStorage.removeItem(STORAGE_KEYBINDINGS_KEY);
  } catch {
    // ignore
  }
  return DEFAULT_KEYBINDINGS.map((b) => ({ ...b }));
}

/**
 * Normalizes a keyboard event into a standardized string representation.
 * Examples: "Ctrl+S", "Ctrl+Shift+P", "Alt+Y", "F5", "Shift+F11"
 */
export function normalizeKeyboardEvent(e: KeyboardEvent): string | null {
  const parts: string[] = [];

  // Ignore standalone modifier presses
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
    return null;
  }

  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");

  let key = e.key;

  // Canonicalize common keys
  if (key === " ") key = "Space";
  else if (key === "Escape") key = "Esc";
  else if (key === "`" || key === "~") key = "`";
  else if (key.length === 1) {
    key = key.toUpperCase();
  }

  parts.push(key);
  return parts.join("+");
}

export function matchesKeybinding(bindingKey: string, e: KeyboardEvent): boolean {
  const target = bindingKey.trim();
  if (!target) return false;

  // Handle chord keybindings like "Ctrl+K Z" (special case: handled via chord state if needed)
  if (target.includes(" ")) {
    return false;
  }

  const normalized = normalizeKeyboardEvent(e);
  if (!normalized) return false;

  return normalized.toLowerCase() === target.toLowerCase();
}

/**
 * Finds all keyboard shortcut collisions/conflicts between registered actions.
 * Returns a map of keyCombo -> array of action labels.
 */
export function findKeybindingConflicts(bindings: KeybindingDef[]): Map<string, string[]> {
  const keyMap = new Map<string, string[]>();
  for (const b of bindings) {
    const key = getEffectiveKey(b).toLowerCase();
    if (!key) continue;
    const existing = keyMap.get(key) ?? [];
    existing.push(b.label);
    keyMap.set(key, existing);
  }

  const conflicts = new Map<string, string[]>();
  for (const [key, labels] of keyMap.entries()) {
    if (labels.length > 1) {
      conflicts.set(key, labels);
    }
  }
  return conflicts;
}

export function exportKeybindingsToJson(bindings: KeybindingDef[]): string {
  const customMap: Record<string, { label: string; key: string; defaultKey: string }> = {};
  for (const b of bindings) {
    customMap[b.id] = {
      label: b.label,
      key: getEffectiveKey(b),
      defaultKey: b.defaultKey,
    };
  }
  return JSON.stringify(customMap, null, 2);
}

export function importKeybindingsFromJson(
  jsonText: string,
  currentBindings: KeybindingDef[]
): { updated: KeybindingDef[]; count: number } {
  const parsed = JSON.parse(jsonText) as Record<string, string | { key?: string }>;
  let count = 0;

  const updated = currentBindings.map((b) => {
    const entry = parsed[b.id];
    let newKey: string | undefined;
    if (typeof entry === "string") {
      newKey = entry.trim();
    } else if (entry && typeof entry === "object" && typeof entry.key === "string") {
      newKey = entry.key.trim();
    }

    if (newKey && newKey.length > 0) {
      count++;
      return { ...b, customKey: newKey };
    }
    return b;
  });

  return { updated, count };
}
