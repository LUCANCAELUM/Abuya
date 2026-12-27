# Abuya Language Support for Visual Studio Code

Syntax highlighting, bracket/indentation rules, and **full LSP support** (`vscode-languageclient`) for **[Abuya](https://github.com/LUCANCAELUM/Abuya)** (`.aby` / `.abu`) — an independent, self-hosting programming language rooted in pure Dholuo.

## Try Abuya in 60 Seconds

1. **Install this extension** from the VS Code Marketplace (`CALLIDUSHUMANUS.abuya-lang`).
2. **Download the standalone native runtime** (zero Node.js or Python required) from [Abuya Releases](https://github.com/LUCANCAELUM/Abuya/releases/tag/v0.2.0):
   - Linux: `abuya-native` (`chmod +x abuya-native`)
   - Windows: `abuya-native.exe`
3. **Write `hello.aby`:**
   ```abuya
   tich main() -> Namba64 !{nyis} {
       nyis("Misawa, Piny!");
       dwoko 0;
   }
   ```
4. **Run it:**
   ```bash
   ./abuya-native stage1.abyc       # Run the self-hosted compiler bytecode
   ```

## Features
- **Syntax Highlighting** for `.aby` and `.abu` files via TextMate grammar (`source.abuya`).
- **Live LSP Integration (`vscode-languageclient`)** over stdio:
  - Real-time `E_PURE_DHOLUO`, syntax, type, ownership, and effect diagnostics
  - Hover documentation
  - Autocomplete (triggers on `.` and `!`)
  - Go-to-definition, document symbols, and formatting
- **Bracket Matching, Auto-Closing & Dholuo Indentation Rules** for `tich`, `miyo`, `ka`, `to`, `kinde`, `kuom`, `kendo`, `tem`, `kawo`, and `gikone`.

## LSP Configuration
By default the extension attempts to start `abuya lsp` via stdio. If `abuya` is not on your `PATH`, syntax highlighting stays active and you can configure the path in VS Code Settings:

```json
{
  "abuya.lsp.enabled": true,
  "abuya.lsp.command": "abuya",
  "abuya.lsp.args": ["lsp"]
}
```

Use **Command Palette → `Abuya: Show Language Server Status`** or **`Abuya: Restart Language Server`** at any time.
