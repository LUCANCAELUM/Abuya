const vscode = require("vscode");
const { LanguageClient, TransportKind } = require("vscode-languageclient/node");

/** @type {LanguageClient | null} */
let client = null;
/** @type {vscode.OutputChannel | null} */
let outputChannel = null;

function getOutputChannel() {
  if (!outputChannel) {
    outputChannel = vscode.window.createOutputChannel("Abuya LSP");
  }
  return outputChannel;
}

async function stopClient() {
  if (!client) {
    return;
  }
  const active = client;
  client = null;
  try {
    await active.stop();
  } catch (err) {
    getOutputChannel().appendLine(`[Abuya LSP] Error stopping client: ${err?.message ?? err}`);
  }
}

async function startClient() {
  const cfg = vscode.workspace.getConfiguration("abuya");
  if (!cfg.get("lsp.enabled", true)) {
    getOutputChannel().appendLine("[Abuya LSP] Disabled via abuya.lsp.enabled=false (syntax highlighting active).");
    return;
  }

  const command = cfg.get("lsp.command", "abuya");
  const args = cfg.get("lsp.args", ["lsp"]);
  const output = getOutputChannel();

  const serverOptions = {
    command,
    args,
    transport: TransportKind.stdio,
    options: {
      env: process.env,
      shell: process.platform === "win32",
    },
  };

  const clientOptions = {
    documentSelector: [
      { scheme: "file", language: "abuya" },
      { scheme: "untitled", language: "abuya" },
    ],
    outputChannel: output,
    synchronize: {
      fileEvents: vscode.workspace.createFileSystemWatcher("**/*.{aby,abu}"),
    },
    initializationFailedHandler: (error) => {
      output.appendLine(
        `[Abuya LSP] Initialization failed (${command} ${args.join(" ")}): ${error?.message ?? error}. Falling back to syntax highlighting only.`,
      );
      return false;
    },
  };

  const nextClient = new LanguageClient("abuya-lsp", "Abuya Language Server", serverOptions, clientOptions);
  client = nextClient;

  try {
    await nextClient.start();
    output.appendLine(`[Abuya LSP] Connected via stdio using '${command} ${args.join(" ")}'.`);
  } catch (err) {
    if (client === nextClient) {
      client = null;
    }
    output.appendLine(
      `[Abuya LSP] Could not start '${command} ${args.join(" ")}': ${err?.message ?? err}. Syntax highlighting remains active.`,
    );
  }
}

async function activate(context) {
  context.subscriptions.push(getOutputChannel());

  context.subscriptions.push(
    vscode.commands.registerCommand("abuya.showStatus", () => {
      const state = client && client.isRunning()
        ? "running (diagnostics, hover, completion, go-to-definition, formatting)"
        : "inactive (syntax highlighting active — set abuya.lsp.command to enable full LSP)";
      vscode.window.showInformationMessage(`Abuya Language Support — LSP: ${state}`);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("abuya.restartLsp", async () => {
      await stopClient();
      await startClient();
    }),
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (e.affectsConfiguration("abuya.lsp")) {
        await stopClient();
        await startClient();
      }
    }),
  );

  await startClient();
}

async function deactivate() {
  await stopClient();
}

module.exports = { activate, deactivate };
