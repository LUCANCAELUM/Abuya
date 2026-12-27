const vscode = require("vscode");
const { spawn } = require("node:child_process");

let lspProc = null;

function activate(context) {
  const output = vscode.window.createOutputChannel("Abuya");
  context.subscriptions.push(output);

  const startLsp = () => {
    const cfg = vscode.workspace.getConfiguration("abuya");
    if (!cfg.get("lsp.enabled", false)) {
      return;
    }
    const cmd = cfg.get("lsp.command", "abuya");
    const args = cfg.get("lsp.args", ["lsp"]);
    try {
      lspProc = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
      lspProc.on("error", (err) => {
        output.appendLine(`[Abuya LSP] Could not start '${cmd}': ${err.message}`);
        lspProc = null;
      });
      lspProc.stderr.on("data", (chunk) => {
        output.appendLine(`[Abuya LSP] ${chunk.toString().trim()}`);
      });
      output.appendLine(`[Abuya LSP] Started '${cmd} ${args.join(" ")}'`);
    } catch (err) {
      output.appendLine(`[Abuya LSP] Failed to spawn: ${err.message}`);
    }
  };

  startLsp();

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("abuya.lsp")) {
        if (lspProc) {
          lspProc.kill();
          lspProc = null;
        }
        startLsp();
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("abuya.showStatus", () => {
      const state = lspProc ? "running" : "disabled (syntax highlighting active)";
      vscode.window.showInformationMessage(`Abuya Language Support — LSP: ${state}`);
    }),
  );
}

function deactivate() {
  if (lspProc) {
    lspProc.kill();
    lspProc = null;
  }
}

module.exports = { activate, deactivate };
