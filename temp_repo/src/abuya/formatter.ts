import { loadVocabulary, TOKEN_RE, tokenize } from "./lexer.js";

const LITERALS = new Set(["true", "false", "null"]);

type Kind = "kw" | "word" | "op";

interface FmtTok {
  kind: Kind;
  text: string;
  unary: boolean;
}

function lineTokens(line: string, vocab: Map<string, string>): [Array<[Kind, string]>, string | null] {
  const toks: Array<[Kind, string]> = [];
  let comment: string | null = null;
  let pos = 0;
  while (pos < line.length) {
    TOKEN_RE.lastIndex = pos;
    const m = TOKEN_RE.exec(line);
    if (!m || !m.groups) break;
    pos = TOKEN_RE.lastIndex;
    const g = m.groups;
    const text = m[0];
    if (g.ws !== undefined) continue;
    if (g.comment !== undefined) {
      comment = text.trimEnd();
      continue;
    }
    let kind: Kind;
    if (g.id !== undefined) {
      const c = vocab.get(text);
      kind = c && !LITERALS.has(c) ? "kw" : "word";
    } else if (g.num !== undefined || g.str !== undefined) {
      kind = "word";
    } else {
      kind = "op";
    }
    toks.push([kind, text]);
  }
  return [toks, comment];
}

function render(toks: Array<[Kind, string]>): string {
  const out: string[] = [];
  let prev: FmtTok | null = null;
  for (const [kind, text] of toks) {
    let unary = false;
    if (kind === "op" && text === "-") {
      unary = prev === null || prev.kind === "kw" || (prev.kind === "op" && ![")", "]", "}"].includes(prev.text));
    }
    const cur: FmtTok = { kind, text, unary };
    let sp = true;
    if (prev === null) sp = false;
    else if (cur.kind === "op" && [")", "]", "}", ",", ":", "."].includes(cur.text)) sp = false;
    else if (prev.kind === "op" && ["(", "[", "{", "."].includes(prev.text)) sp = false;
    else if (prev.unary) sp = false;
    else if (cur.kind === "op" && (cur.text === "(" || cur.text === "[")) {
      sp = !(prev.kind === "word" || (prev.kind === "op" && [")", "]", "}"].includes(prev.text)));
    }
    if (sp) out.push(" ");
    out.push(text);
    prev = cur;
  }
  return out.join("");
}

export function formatSource(src: string, vocab?: Map<string, string>): string {
  const v = vocab ?? loadVocabulary();
  const normalized = src.normalize("NFC");
  tokenize(normalized, v);
  const parsed: Array<["blank" | "comment" | "code", number, string]> = [];
  const stack = [0];

  for (const raw of normalized.split("\n")) {
    const line = raw.replace(/\r$/, "").trimEnd();
    const body = line.replace(/^ +/, "");
    if (!body) {
      parsed.push(["blank", 0, ""]);
      continue;
    }
    if (body.startsWith("#")) {
      parsed.push(["comment", 0, body]);
      continue;
    }
    const ind = line.length - body.length;
    if (ind > stack[stack.length - 1]) stack.push(ind);
    while (ind < stack[stack.length - 1]) stack.pop();
    const [toks, comment] = lineTokens(body, v);
    const text = render(toks) + (comment ? `  ${comment}` : "");
    parsed.push(["code", stack.length - 1, text]);
  }

  let last = 0;
  for (let i = parsed.length - 1; i >= 0; i--) {
    const [k, d] = parsed[i];
    if (k === "code") last = d;
    else if (k === "comment") parsed[i][1] = last;
  }

  const out: string[] = [];
  let blank = false;
  for (const [k, d, t] of parsed) {
    if (k === "blank") {
      blank = out.length > 0;
      continue;
    }
    if (blank) {
      out.push("");
      blank = false;
    }
    out.push("    ".repeat(d) + t);
  }
  return out.length > 0 ? out.join("\n") + "\n" : "";
}
