# Abuya Language Support for Visual Studio Code

Syntax highlighting, bracket/indentation rules, and optional LSP integration for **[Abuya](https://github.com/LUCANCAELUM/Abuya)** (`.aby` / `.abu`) — an independent, self-hosting programming language rooted in pure Dholuo.

## Features
- **Syntax Highlighting** for `.aby` and `.abu` files via TextMate grammar (`source.abuya`).
- **Bracket Matching & Auto-Closing** for `{}`, `[]`, `()`, and strings.
- **Dholuo Indentation Rules** for `tich`, `miyo`, `ka`, `to`, `kinde`, `kuom`, `kendo`, `tem`, `kawo`, and `gikone`.
- **Optional LSP Support** (`abuya.lsp.enabled`, `abuya.lsp.command`, `abuya.lsp.args`).

## Running `.aby` Files Natively
Download `abuya-native` (Linux) or `abuya-native.exe` (Windows) from [Abuya Releases](https://github.com/LUCANCAELUM/Abuya/releases) — no Node.js or Python required at runtime.

## Publishing Notes
```bash
cd vscode-abuya
npx @vscode/vsce package
npx @vscode/vsce publish
```
