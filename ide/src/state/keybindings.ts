export const KEYBINDINGS_STORAGE_KEY = "abuya.ide.keybindings.v1";

export const DEFAULT_COMMAND_SHORTCUTS: Record<string, string> = {
  "abuya.playground": "Ctrl+Shift+Y",
  "abuya.emblem": "Ctrl+Shift+E",
  "abuya.run": "Ctrl+Enter",
  "abuya.build": "",
  "abuya.check": "",
  "abuya.format": "",
  "editor.addCursorAbove": "",
  "editor.addCursorBelow": "",
  "editor.addNextOccurrence": "",
  "editor.selectAllOccurrences": "",
  "editor.addCursorsToLineEnds": "",
  "editor.collapseCursors": "",
  "file.openLocal": "Ctrl+O",
  "file.save": "Ctrl+S",
  "view.palette": "Ctrl+Shift+P",
  "view.quickOpen": "Ctrl+P",
  "view.split": "Ctrl+\\",
  "view.inspector": "",
  "view.minimap": "",
  "view.sidebar": "Ctrl+B",
  "view.console": "Ctrl+J",
  "view.settings": "Ctrl+,",
  "theme.obsidian": "",
  "theme.lolwe": "",
  "theme.daylight": "",
};

/**
 * Loads user-overridden keybinding map from localStorage.
 * Stores explicit overrides (including "" for cleared shortcuts).
 */
export function loadKeybindingOverrides(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(KEYBINDINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string") {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveKeybindingOverrides(overrides: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEYBINDINGS_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // ignore quota / restricted storage
  }
}

export function resolveCommandShortcut(
  commandId: string,
  overrides: Record<string, string>,
  fallback = "",
): string {
  if (Object.prototype.hasOwnProperty.call(overrides, commandId)) {
    return overrides[commandId];
  }
  if (Object.prototype.hasOwnProperty.call(DEFAULT_COMMAND_SHORTCUTS, commandId)) {
    return DEFAULT_COMMAND_SHORTCUTS[commandId];
  }
  return fallback;
}

const SPECIAL_KEY_NAMES: Record<string, string> = {
  " ": "Space",
  Enter: "Enter",
  Escape: "Esc",
  Backspace: "Backspace",
  Tab: "Tab",
  Delete: "Delete",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  "\\": "\\",
  ",": ",",
  ".": ".",
  "/": "/",
};

function normalizeKeyLabel(key: string): string {
  if (SPECIAL_KEY_NAMES[key]) return SPECIAL_KEY_NAMES[key];
  if (/^F\d{1,2}$/i.test(key)) return key.toUpperCase();
  if (key.length === 1) return key.toUpperCase();
  return key;
}

/**
 * Converts a KeyboardEvent into a canonical shortcut string such as "Ctrl+Shift+P".
 * Returns null if only modifier keys are held or if Escape without modifiers is pressed.
 */
export function formatKeyboardEvent(e: KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
    return null;
  }
  const hasMod = e.ctrlKey || e.metaKey || e.altKey;
  const isFnKey = /^F\d{1,2}$/i.test(e.key);
  if (!hasMod && !isFnKey) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(normalizeKeyLabel(e.key));
  return parts.join("+");
}

export function normalizeShortcutString(shortcut: string): string {
  if (!shortcut.trim()) return "";
  const rawParts = shortcut
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let keyPart = "";

  for (const p of rawParts) {
    const low = p.toLowerCase();
    if (low === "ctrl" || low === "cmd" || low === "meta" || low === "mod" || low === "ctrl/cmd") {
      hasCtrl = true;
    } else if (low === "alt" || low === "option") {
      hasAlt = true;
    } else if (low === "shift") {
      hasShift = true;
    } else {
      keyPart = normalizeKeyLabel(p);
    }
  }
  if (!keyPart) return "";
  const out: string[] = [];
  if (hasCtrl) out.push("Ctrl");
  if (hasAlt) out.push("Alt");
  if (hasShift) out.push("Shift");
  out.push(keyPart);
  return out.join("+");
}

export function matchesShortcut(e: KeyboardEvent, shortcut: string): boolean {
  const normTarget = normalizeShortcutString(shortcut);
  if (!normTarget) return false;
  const pressed = formatKeyboardEvent(e);
  if (!pressed) return false;
  return pressed === normTarget;
}
