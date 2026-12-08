import fs from "node:fs";
import path from "node:path";
import { AbuyaError } from "./errors.js";
import { FORBIDDEN_ENGLISH_KEYWORDS } from "./lang/lexer.js";

export const VOCAB_PATH = path.resolve(process.cwd(), "terminology", "vocabulary.json");
export const I64_MAX = (1n << 63n) - 1n;
export const I64_MIN = -(1n << 63n);

export type TokType = "INDENT" | "DEDENT" | "NL" | "EOF" | "NUM" | "STR" | "KW" | "ID" | "OP" | "EFFECT";

export interface Tok {
  type: TokType;
  value: string | number | bigint | null;
  line: number;
  col: number;
  surface?: string;
}

interface VocabFile {
  entries: Array<{ concept: string; dholuo_term: string; aliases?: string[] }>;
  builtins?: Array<{ concept: string; dholuo_term: string; aliases?: string[]; arity: number | [number, number] }>;
}

let cachedVocabFile: VocabFile | null = null;

function readVocabFile(vocabPath?: string): VocabFile {
  if (!vocabPath && cachedVocabFile) return cachedVocabFile;
  const data = JSON.parse(fs.readFileSync(vocabPath || VOCAB_PATH, "utf-8")) as VocabFile;
  if (!vocabPath) cachedVocabFile = data;
  return data;
}

export function loadVocabulary(vocabPath?: string): Map<string, string> {
  const data = readVocabFile(vocabPath);
  const table = new Map<string, string>();
  for (const e of data.entries) {
    if (e.concept.startsWith("kw_") || e.concept.startsWith("op_")) {
      continue;
    }
    for (const rawForm of [e.dholuo_term, ...(e.aliases ?? [])]) {
      const form = rawForm.normalize("NFC");
      const existing = table.get(form);
      if (existing !== undefined && existing !== e.concept) {
        throw new Error(`ambiguous term ${JSON.stringify(form)}: ${existing} vs ${e.concept}`);
      }
      table.set(form, e.concept);
    }
  }
  return table;
}

export function loadBuiltins(vocabPath?: string): Map<string, [string, [number, number]]> {
  const data = readVocabFile(vocabPath);
  const out = new Map<string, [string, [number, number]]>();
  for (const b of data.builtins ?? []) {
    const arity: [number, number] = Array.isArray(b.arity) ? [b.arity[0], b.arity[1]] : [b.arity, b.arity];
    out.set(b.concept, [b.dholuo_term, arity]);
  }
  return out;
}

export function loadBuiltinAliases(vocabPath?: string): Array<{ alias: string; concept: string; arity: [number, number] }> {
  const data = readVocabFile(vocabPath);
  const out: Array<{ alias: string; concept: string; arity: [number, number] }> = [];
  for (const b of data.builtins ?? []) {
    const arity: [number, number] = Array.isArray(b.arity) ? [b.arity[0], b.arity[1]] : [b.arity, b.arity];
    for (const alias of b.aliases ?? []) {
      out.push({ alias, concept: b.concept, arity });
    }
  }
  return out;
}

export const TOKEN_RE =
  /(?<ws> +)|(?<comment>#.*)|(?<num>\d+\.\d+|\d+)|(?<str>"(?:[^"\\\n]|\\.)*")|(?<id>[\p{L}_][\p{L}\p{N}\p{M}_]*)|(?<effect>!\{[^}\n]*\})|(?<op>==|!=|<=|>=|\/\/|->|\|>|[+\-*/%()[\]{}.<>=,:])/uy;

const ESC: Record<string, string> = { n: "\n", t: "\t", '"': '"', "\\": "\\" };

function unescapeStr(body: string, ln: number, col: number): string {
  const out: string[] = [];
  let i = 0;
  while (i < body.length) {
    if (body[i] === "\\") {
      i += 1;
      const ch = body[i];
      if (!(ch in ESC)) {
        throw new AbuyaError(
          "lexical",
          `invalid escape '\\${ch}'`,
          ln,
          col + i,
          'Supported string escapes are \\n, \\t, \\", and \\\\.',
        );
      }
      out.push(ESC[ch]);
    } else {
      out.push(body[i]);
    }
    i += 1;
  }
  return out.join("");
}

function unexpectedCharHint(ch: string): string {
  if (ch === ";") return "Abuya uses newlines instead of semicolons to terminate statements.";
  if (ch === "'") return 'Abuya strings use double quotes ("...") rather than single quotes.';
  if (ch === "&" || ch === "|") return "Use the Dholuo logical operators 'kod' (and) and 'kata' (or).";
  if (ch === "!") return "Use 'ok' for logical negation or '!=' for inequality.";
  if (ch === "@") return "Standard module names like \"@math\" must be wrapped in quotes (e.g. kel \"@math\" kaka math).";
  return `Remove or quote '${ch}' if it is meant to be part of a string.`;
}

export function tokenize(src: string, vocab?: Map<string, string>): Tok[] {
  const v = vocab ?? loadVocabulary();
  const normalized = src.normalize("NFC");
  const toks: Tok[] = [];
  const indents: number[] = [0];
  const lines = normalized.split("\n");

  for (let idx = 0; idx < lines.length; idx++) {
    const ln = idx + 1;
    const line = lines[idx].replace(/\r$/, "");
    const leadMatch = /^[ \t]*/.exec(line);
    const lead = leadMatch ? leadMatch[0] : "";
    if (lead.includes("\t")) {
      throw new AbuyaError(
        "lexical",
        "tabs are not allowed for indentation; use spaces",
        ln,
        1,
        "Replace leading tabs with 4 spaces per block level.",
      );
    }
    const body = line.slice(lead.length);
    if (!body.trim() || body.startsWith("#")) {
      continue;
    }
    const ind = lead.length;
    if (ind > indents[indents.length - 1]) {
      indents.push(ind);
      toks.push({ type: "INDENT", value: null, line: ln, col: 1 });
    } else {
      while (ind < indents[indents.length - 1]) {
        indents.pop();
        toks.push({ type: "DEDENT", value: null, line: ln, col: 1 });
      }
      if (ind !== indents[indents.length - 1]) {
        throw new AbuyaError(
          "lexical",
          "inconsistent indentation",
          ln,
          1,
          `Expected indentation of ${indents[indents.length - 1]} spaces to align with the enclosing block.`,
        );
      }
    }

    let pos = ind;
    while (pos < line.length) {
      TOKEN_RE.lastIndex = pos;
      const m = TOKEN_RE.exec(line);
      const col = pos + 1;
      if (!m || !m.groups) {
        if (line[pos] === '"') {
          throw new AbuyaError(
            "lexical",
            "unterminated string",
            ln,
            col,
            'Close the string literal with a matching \'"\' before the end of the line.',
          );
        }
        throw new AbuyaError(
          "lexical",
          `unexpected character '${line[pos]}'`,
          ln,
          col,
          unexpectedCharHint(line[pos]),
        );
      }
      pos = TOKEN_RE.lastIndex;
      const groups = m.groups;
      if (groups.ws !== undefined || groups.comment !== undefined) {
        continue;
      }
      if (groups.num !== undefined) {
        const text = groups.num;
        if (text.includes(".")) {
          toks.push({ type: "NUM", value: Number(text), line: ln, col });
        } else {
          const val = BigInt(text);
          if (val > I64_MAX) {
            throw new AbuyaError(
              "lexical",
              "integer literal too large (max 2^63-1)",
              ln,
              col,
              "Abuya integers are signed 64-bit values up to 9223372036854775807.",
            );
          }
          toks.push({ type: "NUM", value: val, line: ln, col });
        }
      } else if (groups.str !== undefined) {
        const text = groups.str;
        toks.push({ type: "STR", value: unescapeStr(text.slice(1, -1), ln, col), line: ln, col });
      } else if (groups.id !== undefined) {
        const text = groups.id;
        const forbiddenDholuo = FORBIDDEN_ENGLISH_KEYWORDS[text.toLowerCase()];
        if (forbiddenDholuo) {
          throw new AbuyaError(
            "lexical",
            `English vocabulary '${text}' is strictly forbidden in Abuya. Use authentic Dholuo vocabulary '${forbiddenDholuo}' instead.`,
            ln,
            col,
            `Replace '${text}' with Dholuo '${forbiddenDholuo}'.`,
          );
        }
        const concept = v.get(text);
        if (concept === "gt") {
          toks.push({ type: "OP", value: ">", line: ln, col, surface: text });
        } else if (concept !== undefined) {
          toks.push({ type: "KW", value: concept, line: ln, col, surface: text });
        } else {
          toks.push({ type: "ID", value: text, line: ln, col });
        }
      } else if (groups.effect !== undefined) {
        const rawEff = groups.effect;
        const valid = new Set(["ler", "lok", "nyis", "mbui", "piny", "sawa", "keth", "neno", "sim", "kanyo", "rieko"]);
        const engMap: Record<string, string> = {
          pure: "ler", mut: "lok", io: "nyis", net: "mbui", sys: "piny",
          clock: "sawa", unsafe: "keth", ui: "neno", mobile: "sim", db: "kanyo", ai: "rieko",
        };
        const inner = rawEff.slice(2, -1);
        for (const part of inner.split(",").map((s) => s.trim()).filter(Boolean)) {
          if (engMap[part]) {
            throw new AbuyaError(
              "lexical",
              `English effect '${part}' in ${rawEff} is strictly forbidden in Abuya; use '${engMap[part]}' instead`,
              ln,
              col,
              `Replace '!{${part}}' with Dholuo '!{${engMap[part]}}'.`,
            );
          }
          if (!valid.has(part)) {
            throw new AbuyaError(
              "lexical",
              `unknown effect '${part}' in ${rawEff}`,
              ln,
              col,
              "Supported Dholuo effects are ler, lok, nyis, mbui, piny, sawa, keth, neno, sim, kanyo, and rieko.",
            );
          }
        }
        toks.push({ type: "EFFECT", value: rawEff, line: ln, col, surface: rawEff });
      } else if (groups.op !== undefined) {
        toks.push({ type: "OP", value: groups.op, line: ln, col });
      }
    }
    toks.push({ type: "NL", value: null, line: ln, col: line.length + 1 });
  }

  while (indents.length > 1) {
    indents.pop();
    toks.push({ type: "DEDENT", value: null, line: lines.length, col: 1 });
  }
  toks.push({ type: "EOF", value: null, line: lines.length + 1, col: 1 });
  return toks;
}
