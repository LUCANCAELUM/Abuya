import { translate } from "./messages.js";

export class AbuyaError extends Error {
  readonly kind: string;
  readonly msg: string;
  readonly line: number;
  readonly col: number;

  constructor(kind: string, msg: string, line = 0, col = 0) {
    super(msg);
    this.kind = kind;
    this.msg = msg;
    this.line = line;
    this.col = col;
  }

  render(source?: string, filename = "<stdin>", severity = "error", lang?: string): string {
    const out = [
      `${severity}[${this.kind}]: ${translate(this.msg, lang)}`,
      `  --> ${filename}:${this.line}:${this.col}`,
    ];
    if (source !== undefined) {
      const lines = source.split("\n");
      if (this.line >= 1 && this.line <= lines.length) {
        const text = lines[this.line - 1].replace(/\r$/, "");
        const lnStr = String(this.line).padStart(3, " ");
        out.push("   |", `${lnStr}| ${text}`, "   | " + " ".repeat(Math.max(this.col - 1, 0)) + "^");
      }
    }
    return out.join("\n");
  }
}
