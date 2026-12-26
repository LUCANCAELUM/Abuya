import assert from "node:assert/strict";
import test from "node:test";

import { TerminologyRegistry } from "../src/abuya/TerminologyRegistry.js";
import { I64_MAX, loadVocabulary, tokenize as tokenizeLegacy } from "../src/abuya/lexer.js";
import { AbuyaError } from "../src/abuya/errors.js";
import { decodeUtf8Strict, tokenizeAbuya, type Keyword } from "../src/abuya/lang/lexer.js";

function nonEofTokens(src: string, registry?: TerminologyRegistry) {
  const res = tokenizeAbuya(src, registry);
  return {
    ...res,
    list: res.tokens.filter((t) => t.kind !== "EOF"),
    eof: res.tokens[res.tokens.length - 1],
  };
}

test("Lexer 1: All Dholuo and core ABUYA (.aby) keywords tokenize to exact canonical forms", () => {
  const keywordCases: Array<[string, Keyword, "KW" | "BOOL"]> = [
    ["chwech", "Chwech", "KW"],
    ["ket", "Chwech", "KW"],
    ["nyiso", "Nyiso", "KW"],
    ["ka", "Nyiso", "KW"],
    ["nyis", "Print", "KW"],
    ["dwoko", "Dwoko", "KW"],
    ["dok", "Dwoko", "KW"],
    ["miyo", "Miyo", "KW"],
    ["Yie", "Yie", "KW"],
    ["Ketho", "Ketho", "KW"],
    ["Nitie", "Nitie", "KW"],
    ["Onge", "Onge", "KW"],
    ["adiera", "Adiera", "BOOL"],
    ["adier", "Adiera", "BOOL"],
    ["miriambo", "Miriambo", "BOOL"],
    ["kel", "Import", "KW"],
    ["kaka", "As", "KW"],
    ["tich", "Function", "KW"],
    ["kido", "Type", "KW"],
    ["to", "Else", "KW"],
    ["to_ka", "Elif", "KW"],
    ["kinde", "While", "KW"],
    ["kuom", "For", "KW"],
    ["e", "In", "KW"],
    ["kendo", "Repeat", "KW"],
    ["sa", "Times", "KW"],
    ["chiw_achiel", "Yield", "KW"],
    ["wuok", "Break", "KW"],
    ["dhi_nyime", "Continue", "KW"],
    ["kod", "And", "KW"],
    ["kata", "Or", "KW"],
    ["ok", "Not", "KW"],
  ];

  for (const [surface, expectedKw, expectedKind] of keywordCases) {
    const { list, errors } = nonEofTokens(surface);
    assert.equal(errors.length, 0, `Unexpected error lexing '${surface}'`);
    assert.equal(list.length, 1, `Expected single token for '${surface}'`);
    assert.equal(list[0].kind, expectedKind);
    assert.equal(list[0].value, expectedKw);
    assert.equal(list[0].morph.canonicalKeyword, expectedKw);
    assert.equal(list[0].morph.lexeme, surface);
  }
});

test("Lexer 2: Dholuo +ATR/-ATR allomorphs, NFD->NFC normalization, tone metadata, and TerminologyRegistry status", () => {
  const allomorphs: Array<[string, Keyword, "Positive" | "Negative" | null]> = [
    ["chwêch", "Chwech", "Positive"],
    ["chwe\u0302ch", "Chwech", "Positive"], // NFD circumflex
    ["chwɛch", "Chwech", "Negative"],
    ["nyîso", "Nyiso", "Positive"],
    ["nyïso", "Nyiso", "Negative"],
    ["dwôko", "Dwoko", "Positive"],
    ["dwɔkɔ", "Dwoko", "Negative"],
    ["mîyo", "Miyo", "Positive"],
    ["mïyo", "Miyo", "Negative"],
  ];

  const registry = new TerminologyRegistry();
  for (const [surface, expectedKw, expectedAtr] of allomorphs) {
    const { list, errors } = nonEofTokens(surface, registry);
    assert.equal(errors.length, 0);
    assert.equal(list[0].kind, "KW");
    assert.equal(list[0].morph.canonicalKeyword, expectedKw);
    assert.equal(list[0].morph.normalizedLexeme, surface.normalize("NFC"));
    assert.equal(list[0].morph.atrClass, expectedAtr);
  }

  // Tone detection (High acute \u0301, Low grave \u0300, Contour both)
  const toneRes = nonEofTokens("be\u0301r lo\u0300w ka\u0301ra\u0300");
  assert.equal(toneRes.errors.length, 0);
  assert.equal(toneRes.list[0].morph.toneMetadata, "High");
  assert.equal(toneRes.list[1].morph.toneMetadata, "Low");
  assert.equal(toneRes.list[2].morph.toneMetadata, "Contour");

  // TerminologyRegistry status attached to known Dholuo constructs
  const chwechTok = nonEofTokens("chwech", registry).list[0];
  assert.ok(chwechTok.morph.validationStatus);
});

test("Lexer 3: Identifiers handle ASCII, Unicode diacritics, IPA vowels, and underscores", () => {
  const src = `alpha _hidden user_2 nengo_piny nyîng kɛtho_1 _ ma ma_val adiera_x`;
  const { list, errors } = nonEofTokens(src);
  assert.equal(errors.length, 0);

  assert.deepEqual(
    list.map((t) => [t.kind, t.value]),
    [
      ["IDENT", "alpha"],
      ["IDENT", "_hidden"],
      ["IDENT", "user_2"],
      ["IDENT", "nengo_piny"],
      ["IDENT", "nyîng"],
      ["IDENT", "kɛtho_1"],
      ["UNDERSCORE", "_"],
      ["IDENT", "ma"],
      ["IDENT", "ma_val"],
      ["IDENT", "adiera_x"],
    ],
  );

  // NFD identifier normalizes to NFC in value & normalizedLexeme while keeping raw lexeme
  const nfdIdent = "nyi\u0302ng";
  const idRes = nonEofTokens(nfdIdent);
  assert.equal(idRes.list[0].kind, "IDENT");
  assert.equal(idRes.list[0].value, nfdIdent.normalize("NFC"));
  assert.equal(idRes.list[0].morph.lexeme, nfdIdent);
  assert.equal(idRes.list[0].morph.normalizedLexeme, nfdIdent.normalize("NFC"));
});

test("Lexer 4: All ownership markers, effect annotations, operators, and punctuation tokenize accurately", () => {
  const ownershipSrc = "^x &y &!z";
  const ownRes = nonEofTokens(ownershipSrc);
  assert.equal(ownRes.errors.length, 0);
  assert.deepEqual(
    ownRes.list.filter((t) => t.kind === "OWN").map((t) => [t.value, t.morph.ownershipMarker]),
    [
      ["^", "Owned"],
      ["&", "SharedBorrow"],
      ["&!", "ExclusiveBorrow"],
    ],
  );

  const effectSrc = "!{ler} !{lok, nyis, mbui, piny, sawa, keth} !{}";
  const effRes = nonEofTokens(effectSrc);
  assert.equal(effRes.errors.length, 0);
  assert.equal(effRes.list.length, 3);
  assert.deepEqual(effRes.list[0].morph.effectMarker, ["ler"]);
  assert.deepEqual(effRes.list[1].morph.effectMarker, ["lok", "nyis", "mbui", "piny", "sawa", "keth"]);
  assert.deepEqual(effRes.list[2].morph.effectMarker, []);

  // Multi-char operators
  const multiOps = "|> -> => == != <= >= += -= *= /=";
  const multiRes = nonEofTokens(multiOps);
  assert.equal(multiRes.errors.length, 0);
  assert.deepEqual(
    multiRes.list.map((t) => [t.kind, t.value]),
    ["|>", "->", "=>", "==", "!=", "<=", ">=", "+=", "-=", "*=", "/="].map((op) => ["OP", op]),
  );

  // Single-char operators vs punctuation
  const singleOps = "= < > + - * / % | [ ] : ; , . ( ) { }";
  const singleRes = nonEofTokens(singleOps);
  assert.equal(singleRes.errors.length, 0);
  assert.deepEqual(
    singleRes.list.map((t) => [t.kind, t.value]),
    [
      ["OP", "="],
      ["OP", "<"],
      ["OP", ">"],
      ["OP", "+"],
      ["OP", "-"],
      ["OP", "*"],
      ["OP", "/"],
      ["OP", "%"],
      ["OP", "|"],
      ["OP", "["],
      ["OP", "]"],
      ["PUNCT", ":"],
      ["PUNCT", ";"],
      ["PUNCT", ","],
      ["PUNCT", "."],
      ["PUNCT", "("],
      ["PUNCT", ")"],
      ["PUNCT", "{"],
      ["PUNCT", "}"],
    ],
  );
});

test("Lexer 5: Integer, float, string, and Dholuo boolean literals preserve exact values and raw string bytes", () => {
  const numSrc = "0 42 1_000_000 9007199254740993 3.14 0.5 1_234.56_78";
  const numRes = nonEofTokens(numSrc);
  assert.equal(numRes.errors.length, 0);
  assert.equal(numRes.list[0].kind, "INT");
  assert.equal(numRes.list[0].intVal, 0n);
  assert.equal(numRes.list[1].intVal, 42n);
  assert.equal(numRes.list[2].intVal, 1000000n);
  assert.equal(numRes.list[3].intVal, 9007199254740993n);
  assert.equal(numRes.list[4].kind, "FLOAT");
  assert.equal(numRes.list[4].floatVal, 3.14);
  assert.equal(numRes.list[5].floatVal, 0.5);
  assert.equal(numRes.list[6].floatVal, 1234.5678);

  // Strings: escapes + raw NFD preservation (strings must NOT be NFC-altered)
  const nfdStr = "e\u0302";
  const strSrc = `"hello\\n\\t\\r\\"\\\\world" "${nfdStr}" "emoji 👋🏾!"`;
  const strRes = nonEofTokens(strSrc);
  assert.equal(strRes.errors.length, 0);
  assert.equal(strRes.list.length, 3);
  assert.equal(strRes.list[0].value, 'hello\n\t\r"\\world');
  assert.equal(strRes.list[1].value, nfdStr);
  assert.notEqual(strRes.list[1].value, nfdStr.normalize("NFC"));
  assert.equal(strRes.list[2].value, "emoji 👋🏾!");

  // Booleans
  const boolRes = nonEofTokens("adiera adier miriambo");
  assert.equal(boolRes.errors.length, 0);
  assert.deepEqual(
    boolRes.list.map((t) => [t.kind, t.value, t.boolVal]),
    [
      ["BOOL", "Adiera", true],
      ["BOOL", "Adiera", true],
      ["BOOL", "Miriambo", false],
    ],
  );
});

test("Lexer 6: UTF-8 byte/scalar/grapheme spans, comments, and error diagnostics work accurately", () => {
  const src = `# hash comment\n// slash comment\nchwech wèr = "ok";\n`;
  const { list, errors, eof } = nonEofTokens(src);
  assert.equal(errors.length, 0);
  assert.equal(list[0].value, "Chwech");
  assert.equal(list[0].morph.sourceSpan.line, 3);
  assert.equal(list[0].morph.sourceSpan.col, 1);

  const unicodeIdent = list[1];
  assert.equal(unicodeIdent.kind, "IDENT");
  assert.equal(unicodeIdent.value, "wèr");
  assert.equal(unicodeIdent.morph.sourceSpan.line, 3);
  assert.equal(unicodeIdent.morph.sourceSpan.col, 8);
  assert.ok(eof.kind === "EOF");

  const spanSrc = `chwech nyîng = 7;\n`;
  const bytes = new TextEncoder().encode(spanSrc);
  const spanRes = tokenizeAbuya(bytes);
  assert.equal(spanRes.errors.length, 0);
  const ident = spanRes.tokens[1];
  assert.equal(ident.value, "nyîng");
  assert.equal(ident.morph.sourceSpan.line, 1);
  assert.equal(ident.morph.sourceSpan.col, 8);
  assert.equal(ident.morph.sourceSpan.byteEnd - ident.morph.sourceSpan.byteStart, 6); // î is 2 UTF-8 bytes
  assert.equal(ident.morph.sourceSpan.scalarEnd - ident.morph.sourceSpan.scalarStart, 5);
  assert.equal(ident.morph.sourceSpan.graphemeEnd - ident.morph.sourceSpan.graphemeStart, 5);

  // Invalid UTF-8 bytes must reject strictly
  assert.throws(() => decodeUtf8Strict(new Uint8Array([0xff, 0xfe])), TypeError);

  // Unterminated string literal, unknown effect, unterminated effect, and unexpected character
  const errSrc = `@ !{bad_eff} !{ler\n"unterminated`;
  const errRes = tokenizeAbuya(errSrc);
  const codes = new Set(errRes.errors.map((e) => e.code));
  assert.ok(codes.has("E_LEX_CHAR"));
  assert.ok(codes.has("E_UNKNOWN_EFFECT"));
  assert.ok(codes.has("E_LEX_EFFECT"));
  assert.ok(codes.has("E_LEX_UNTERM_STR"));
});

test("Lexer 7: Legacy Dholuo (.abu) lexer covers Dholuo keywords, indentation, operators, and literals", () => {
  const vocab = loadVocabulary();
  assert.equal(vocab.get("ket"), "let");
  assert.equal(vocab.get("chik"), "const");
  assert.equal(vocab.get("nyis"), "print");
  assert.equal(vocab.get("tich"), "func");
  assert.equal(vocab.get("dok"), "return");

  const abuSrc = [
    'chik nying = "Abuya"',
    "ket namba = 42",
    "ket rat = 3.5",
    "ket b = adier kod ok miriambo kata adier",
    "ka namba moloyo 10:",
    "    nyis nying, namba, rat, b",
    "kinde namba > 0:",
    "    namba = namba - 1",
    "kendo 2 sa:",
    "    nyis 1",
  ].join("\n");

  const toks = tokenizeLegacy(abuSrc, vocab);
  const kwConcepts = toks.filter((t) => t.type === "KW").map((t) => t.value);
  assert.ok(kwConcepts.includes("const"));
  assert.ok(kwConcepts.includes("let"));
  assert.ok(kwConcepts.includes("print"));
  assert.ok(kwConcepts.includes("true"));
  assert.ok(kwConcepts.includes("false"));
  assert.ok(kwConcepts.includes("and"));
  assert.ok(kwConcepts.includes("or"));
  assert.ok(kwConcepts.includes("not"));
  assert.ok(kwConcepts.includes("if"));
  assert.ok(kwConcepts.includes("while"));
  assert.ok(kwConcepts.includes("repeat"));
  assert.ok(kwConcepts.includes("times"));
  assert.ok(toks.some((t) => t.type === "OP" && t.value === ">" && t.surface === "moloyo"));
  assert.ok(toks.some((t) => t.type === "INDENT"));
  assert.ok(toks.some((t) => t.type === "DEDENT"));
  assert.ok(toks.some((t) => t.type === "NUM" && t.value === 42n));
  assert.ok(toks.some((t) => t.type === "NUM" && t.value === 3.5));
  assert.ok(toks.some((t) => t.type === "STR" && t.value === "Abuya"));

  // I64 overflow and invalid character error diagnostics
  assert.throws(
    () => tokenizeLegacy(`ket big = ${I64_MAX + 1n}`, vocab),
    (err: unknown) => err instanceof AbuyaError && err.kind === "lexical",
  );
  assert.throws(
    () => tokenizeLegacy("ket x = 1; ket y = 2", vocab),
    (err: unknown) => err instanceof AbuyaError && err.message.includes("unexpected character"),
  );
});
