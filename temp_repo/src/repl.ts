#!/usr/bin/env node
/**
 * Interactive REPL for the Abuya Programming Language (Algorithmic BI-tonal Unified Yield Architecture).
 * Allows users to type and execute Abuya code line-by-line in the terminal.
 */

import { runNyasaye, type NyasayeOptions } from "./abuya/nyasaye.js";

export async function runRepl(options: NyasayeOptions = {}): Promise<number> {
  return await runNyasaye({
    baseDir: process.cwd(),
    permissions: ["fs", "net"],
    ...options,
  });
}

// Execute when invoked directly from the command line
const isDirectRun = process.argv[1] && (
  process.argv[1].endsWith("/repl.ts") ||
  process.argv[1].endsWith("/repl.js") ||
  process.argv[1].endsWith("/repl")
);

if (isDirectRun) {
  runRepl()
    .then((code) => {
      process.exit(code);
    })
    .catch((err) => {
      process.stderr.write(`ketho: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}
