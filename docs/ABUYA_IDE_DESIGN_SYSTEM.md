# Abuya Studio IDE — Design System & Visual Architecture Specification

**Version:** 1.0.0  
**Scope:** Flagship Desktop & Web IDE for the Abuya Programming Language  
**Design Philosophy:** Elite Scandinavian & African Minimalist Precision (Linear, Zed, Raycast parity)

---

## 1. Color Palette System

The Abuya Studio color system is built around high-legibility dark canvas surfaces with high-contrast semantic syntax tokens tailored specifically for Dholuo morphological markers and memory ownership.

### 1.1 Neutral Canvas & Structural Surfaces (Obsidian Default)

| Token Name | Hex Value | RGBA Fallback | Purpose & Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#0A0D12` / `#0B0D10` | `rgba(11, 13, 16, 1.0)` | Root application background, gutter, activity bar canvas |
| `--bg-surface-1` | `#101318` | `rgba(16, 19, 24, 1.0)` | Primary sidebar, panels, status drawer, modals |
| `--bg-surface-2` | `#161A21` | `rgba(22, 26, 33, 1.0)` | Hover states, tab backgrounds, active list items, tooltips |
| `--bg-surface-3` | `#1D222B` | `rgba(29, 34, 43, 1.0)` | Selected items, dropdown popovers, active inputs |
| `--border-hairline` | `#1F242D` | `rgba(31, 36, 45, 1.0)` | 1px hairline dividers between panels, tab bars, headers |
| `--border-strong` | `#2D3442` | `rgba(45, 52, 66, 1.0)` | Active borders, modal outlines, focused input rings |
| `--text-primary` | `#E6EAF0` | `rgba(230, 234, 240, 1.0)` | High-contrast code text, file labels, primary headings |
| `--text-secondary` | `#949EAE` | `rgba(148, 158, 174, 1.0)` | File extensions, secondary panel text, inactive tabs |
| `--text-muted` | `#5E6778` | `rgba(94, 103, 120, 1.0)` | Line numbers, comments, disabled states, keybindings |

### 1.2 Accent & Brand Hues

| Token Name | Hex Value | Interaction State | Visual Context |
| :--- | :--- | :--- | :--- |
| `--accent-primary` | `#14B8A6` (Teal) | Default Accent | Primary buttons, active tab indicators, cursor |
| `--accent-hover` | `#2DD4BF` | Hover / Focus | Hovered CTAs, cursor focus rings |
| `--accent-subtle` | `rgba(20, 184, 166, 0.14)` | Selection Field | Monaco editor selection, highlighted AST spans |
| `--accent-sky` | `#38BDF8` (Lake Victoria / Lolwe) | Secondary Brand | Coroutine streams, effect brackets, AST nodes |

### 1.3 Semantic Status & Diagnostics

| Status | Hex Value | Background Tint | Usage |
| :--- | :--- | :--- | :--- |
| **Ok / Nominal** | `#22C55E` / `#34D399` | `rgba(34, 197, 94, 0.15)` | Clean compilation, test pass, Git added lines |
| **Warning / Siem** | `#EAB308` / `#FBBF24` | `rgba(234, 179, 8, 0.15)` | Unused variable warning, Git modified lines |
| **Error / Ketho** | `#EF4444` / `#F87171` | `rgba(239, 68, 68, 0.15)` | Compiler diagnostics, `E_PURE_DHOLUO` errors |

---

## 2. Syntax Highlighting Specification (Monarch & AST)

Abuya's syntax highlighting reflects the language's unique grammatical markers (mutability prefixes, ownership sigils, and effect scopes):

| Grammatical Construct | Token Class | Hex Value | Font Style | Example |
| :--- | :--- | :--- | :--- | :--- |
| **Keywords & Control Flow** | `keyword` | `#C084FC` / `#38BDF8` | Bold | `chwech`, `ket`, `chik`, `tich`, `ka`, `to`, `dok` |
| **Ownership Sigils** | `operator.ownership` | `#2DD4BF` | Bold | `^` (move/own), `&` (borrow), `&!` (mut borrow) |
| **Effect Annotations** | `annotation.effect` | `#38BDF8` | Italic | `!{ler}`, `!{lok}`, `!{nyis}`, `!{neno}`, `!{sim}` |
| **Type Identifiers** | `type.identifier` | `#FBBF24` / `#FCD34D` | Normal | `Namba64`, `Ratong64`, `Wach`, `Duoko<T, E>` |
| **Functions & Coroutines** | `entity.name.function` | `#60A5FA` | Normal | `dupl_ler`, `chan_kwan`, `miyo_fib` |
| **Built-in Functions** | `support.function` | `#34D399` | Normal | `nyis`, `kwan`, `neno_skirin`, `mbui_yo`, `kanyo_ket` |
| **Literals (Boolean/Empty)**| `constant.language` | `#FB923C` | Bold | `adier` (true), `miriambo` (false), `onge` (unit) |
| **Numeric Literals** | `number` | `#FDBA74` | Tabular | `42`, `3.14159`, `0xFF` |
| **String Literals** | `string` | `#86EFAC` | Normal | `"Wiye mar Abuya"` |
| **String Escapes** | `string.escape` | `#2DD4BF` | Normal | `\n`, `\t`, `\"` |
| **Code Comments** | `comment` | `#5E6778` | Italic | `// Chenro mar Abuya` |
| **English Keywords (Banned)**| `invalid` | `#EF4444` | Underline | `function`, `let`, `if`, `return` (Triggers `E_PURE_DHOLUO`) |

---

## 3. Typography Stack & Spatial Scales

```css
/* Typography Stack */
--font-display: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
--font-sans: "Inter", "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif;
--font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
```

### 3.1 Type Scale

- **Micro (11px / 14px leading)**: Line numbers, git commit hashes, status bar metrics (`font-mono tabular-nums`).
- **Small (12px / 16px leading)**: File tree labels, breadcrumbs, tab titles, CodeLens annotations.
- **Base (13px / 20px leading)**: Monaco code editor text, terminal console output, settings options.
- **Medium (14px / 20px leading, weight 500/600)**: Section headers, dialog subheaders, command palette entries.
- **Large (16px / 24px leading, weight 600)**: Modal titles, pipeline inspector stage headers.
- **Display (20px / 28px leading, weight 700)**: Application title, welcome banner, showcase headings.

---

## 4. Grid, Dimensions & Spacing System

All components adhere to an exact **4px / 8px spatial grid**:

```
 4px  ·  [xxs]   Icon padding, tab close button gap
 8px  ·  [xs]    Compact padding, breadcrumb gap, item row gaps
12px  ·  [sm]    Standard panel header padding, dropdown item padding
16px  ·  [md]    Container outer padding, modal dialog inset
24px  ·  [lg]    Section gap, major layout division
32px  ·  [xl]    Empty state margin, welcome view hero spacing
```

### 4.1 Shell Layout Geometry

```
+-----------------------------------------------------------------------------------------+
| Title Bar & Top Breadcrumb (36px fixed height, 1px bottom border #1F242D)               |
+----+-------------------+---------------------------------------+------------------------+
|    |                   |                                       |                        |
| R  | Primary Sidebar   | Monaco Editor Canvas                  | Right Drawer           |
| A  | (Explorer / Git)  | (Split-view horizontal / vertical)    | (Pipeline Inspector)   |
| I  | 260px default     | Tabs: 34px height                     | 340px resizable        |
| L  | 1px right border  | CodeLens: 18px line height            | 1px left border        |
|    |                   |                                       |                        |
| 48 |                   |                                       |                        |
| px |                   |                                       |                        |
|    +-------------------+---------------------------------------+------------------------+
|    | Bottom Drawer / Terminal Console (220px default, 1px top border #1F242D)           |
+----+------------------------------------------------------------------------------------+
| Status Bar (24px fixed height, 1px top border #1F242D, flex items with gap-4)           |
+-----------------------------------------------------------------------------------------+
```

1. **Activity Rail**: 48px fixed width, 0px margin, icons 20px SVG centered with 8px radius hover pills.
2. **Primary Sidebar**: 260px default (min 200px, max 480px) with custom resizer handle.
3. **Editor Split Pane**: Flexible ratio, supporting 1, 2, or 3 splits with synced cursors.
4. **Bottom Console Drawer**: 220px default (min 120px, max 500px) with tabbed XTerm PTY, Output, and Diagnostics.
5. **Right Inspector Drawer**: 340px default (min 280px, max 600px) for AST, SSA IR, and CFG graph inspection.
6. **Status Bar**: 24px fixed height, `font-mono tabular-nums text-xs`, zero horizontal layout shift.

---

## 5. Micro-Interactions & Transitions

- **Transitions**: Compositor-only (`transform`, `opacity`, `background-color`) capped at `150ms cubic-bezier(0.16, 1, 0.3, 1)`.
- **Borders**: Strictly 1px solid hairline (`#1F242D`). No multi-pixel borders, no drop shadow clutter.
- **Scrollbars**: 8px width custom scrollbars with transparent track and `#2D3442` thumb (`border-radius: 4px`).
