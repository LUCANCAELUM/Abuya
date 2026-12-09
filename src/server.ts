import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";
import { attachIdePtyWebSocket, createIdeRouter } from "./ide/ideRoutes.js";
import { compileToC, compileToLLVM, compileToSSA, compileToWasm, validateLLVMIR } from "./abuya/compiler.js";
import { debugSource } from "./abuya/debugger.js";
import { AbuyaError } from "./abuya/errors.js";
import { runSource } from "./abuya/interpreter.js";
import { tokenize, VOCAB_PATH } from "./abuya/lexer.js";
import { analyzePhase1Source } from "./abuya/morphological.js";
import { lintDholuo } from "./abuya/ndik.js";
import { parse } from "./abuya/parser.js";
import { Analyzer } from "./abuya/semantic.js";
import { runTestSuite } from "./abuya/testing.js";
import { runBytecode } from "./abuya/vm.js";
import { defaultTerminologyRegistry, type ValidationStatus } from "./abuya/TerminologyRegistry.js";
import { AbuyaDebuggerProfiler } from "./abuya/lang/debugger.js";
import { visualizeAbuyaAst } from "./abuya/lang/ast_visualizer.js";
import { formatAbuya } from "./abuya/lang/formatter.js";
import { AbuyaLspServer } from "./abuya/lang/lsp.js";
import { buildAbuyaProject, compileAndRunAbuya, createDefaultManifest, serializeAbuyaToml } from "./abuya/lang/pkg.js";
import { ABUYA_LANGUAGE_IDENTITY, ABUYA_PHASE_SPECS, FORMAL_EBNF_GRAMMAR, PRATT_PRECEDENCE_TABLE, type EffectKind } from "./abuya/lang/spec.js";

const ROOT = process.cwd();
const EXAMPLES_DIR = path.join(ROOT, "examples");
const PORT = 3000;

function loadExamples(): { main: Record<string, string>; tests: Record<string, string> } {
  const main: Record<string, string> = {};
  const tests: Record<string, string> = {};
  try {
    const files = fs
      .readdirSync(EXAMPLES_DIR)
      .filter((f) => (f.endsWith(".abu") || f.endsWith(".aby")) && !f.endsWith(".test.abu"))
      .sort((a, b) => {
        if (a === "acceptance.abu") return -1;
        if (b === "acceptance.abu") return 1;
        return a.localeCompare(b);
      });
    for (const file of files) {
      main[file] = fs.readFileSync(path.join(EXAMPLES_DIR, file), "utf-8");
      if (file.endsWith(".abu")) {
        const testPath = path.join(EXAMPLES_DIR, file.slice(0, -4) + ".test.abu");
        if (fs.existsSync(testPath)) {
          tests[file] = fs.readFileSync(testPath, "utf-8");
        }
      }
    }
  } catch {
    // examples directory missing or empty
  }
  return { main, tests };
}

interface SyntaxGuideSection {
  id: string;
  category: "core" | "control" | "types" | "abuya" | "concurrency" | "science" | "tooling";
  title: string;
  dholuoKeywords: string;
  grammar: string;
  summary: string;
  rules: string[];
  code: string;
  target: "main" | "tests";
}

const SYNTAX_GUIDES: SyntaxGuideSection[] = [
  {
    id: "lexical",
    category: "core",
    title: "1. Lexical Structure, Indentation & UTF-8 Identifiers",
    dholuoKeywords: "# · 4-space INDENT/DEDENT · \\n \\t \\\" \\\\ · Unicode NFD \\p{M}",
    grammar: "Ident ::= [\\p{L}_] [\\p{L}\\p{M}\\p{N}_]*   |   Comment ::= '#' [^\\n]*",
    summary: "Source files are UTF-8 encoded. Significant indentation defines block scope after ':', matching off-side rules like Python.",
    rules: [
      "Hard tabs (\\t) in leading indentation are syntax errors; use exact multiples of 4 spaces (verified by 'ndik' and 'chan').",
      "Inside matching '()', '[]', or '{}', indentation changes and NEWLINE tokens are suppressed to allow multi-line expressions.",
      "Identifiers support combining diacritics (\\p{M}) and Dholuo open vowels (ɛ, ɔ, ɩ, ʋ) so tonal and ATR markers remain part of the token.",
      "String literals use double quotes \"...\" only; escape sequences supported are \\n, \\t, \\\", and \\\\.",
    ],
    code: "# UTF-8 Dholuo identifiers and multi-line list\nket kwan_duto = [\n    10,\n    20,\n    30,\n]\nket nying = \"Abuya\\t0.2\"\nnyis nying, kwan_duto",
    target: "main",
  },
  {
    id: "vars",
    category: "core",
    title: "2. Bindings, Constants, Type Annotations & Scope",
    dholuoKeywords: "ket · chik · : type · = (assign)",
    grammar: "Decl ::= ('ket' | 'chik') IDENT (':' Type)? '=' Expr   |   Assign ::= LValue '=' Expr",
    summary: "Variables use lexical block scope. 'ket' creates a mutable slot; 'chik' creates an immutable constant.",
    rules: [
      "Re-declaring an already defined name in the same block scope is a compile-time semantic error.",
      "Assignment ('x = v') updates the nearest enclosing variable binding; assigning to an undeclared name or a 'chik' constant fails.",
      "Optional static type annotations use ':' after parameter/variable names and '-> RetType' on functions.",
      "Nested functions capture enclosing bindings by lexical closure; top-level and block 'tich' declarations are hoisted within their block.",
    ],
    code: "ket higa: namba_lilo = 20\nhiga = 21\nchik PI: ratong = 3.14159\nket le: jolist[wach] = [\"Kwach\", \"Thuon\"]\nnyis higa, PI, le",
    target: "main",
  },
  {
    id: "types-primitives",
    category: "types",
    title: "3. Primitive Types, 64-Bit Integer Overflow & Strict Equality",
    dholuoKeywords: "namba_lilo · ratong · wach · adier · miriambo · onge · kit_gi",
    grammar: "Num ::= INT64 | FLOAT64   |   Bool ::= 'adier' | 'miriambo'   |   Null ::= 'onge'",
    summary: "Dynamically typed core with strict distinction between 64-bit signed ints, IEEE-754 floats, booleans, immutable strings, and null.",
    rules: [
      "Integers ('namba_lilo') are arbitrary-checked signed 64-bit values (-2^63 .. 2^63-1); overflow raises a runtime error instead of silently wrapping.",
      "Strings ('wach') are UTF-8, indexable (s[i] returns a 1-char string), iterable, and immutable (index assignment is rejected).",
      "Booleans ('adier' / 'miriambo') do NOT coerce to numbers or truthy integers: 'adier == 1' is miriambo, and conditions require explicit bools.",
      "Type conversions are always explicit via lok_wach(x), lok_namba(x), lok_ratong(x), lok_adier(x); inspect any runtime type via kit_gi(x).",
    ],
    code: "ket n: namba_lilo = 42\nket f: ratong = n / 5\nket fl: namba_lilo = n // 5\nnyis kit_gi(n), f, fl, (adier == 1), lok_wach(n)",
    target: "main",
  },
  {
    id: "operators",
    category: "core",
    title: "4. Operators, Exact Precedence Table & Short-Circuit Logic",
    dholuoKeywords: "() . [] · ok - · * / // % · + - · == != < <= > >= moloyo · kod · kata · |>",
    grammar: "Prec(hi->lo): Postfix > Unary(ok,-) > Mul(*,/,//,%) > Add(+,-) > Cmp(==,!=,<,<=,>,>=,moloyo) > kod > kata > |>",
    summary: "Arithmetic, comparison, short-circuit boolean operators, and left-to-right data pipelines obey a strict 8-tier precedence table.",
    rules: [
      "'/' always produces ratong (float); '//' and '%' require int operands and truncate/mod toward JS/Abuya integer semantics; zero divisors raise an error.",
      "'+' on two strings concatenates; 'str * n' repeats the string n times (n >= 0); mismatched '+' types raise a type error.",
      "'moloyo' is exact infix greater-than ('>'); 'kod' (AND) and 'kata' (OR) short-circuit and require boolean operands on evaluated sides.",
      "'|>' (lowest precedence, level 1) pipes LHS as the 1st argument into RHS: 'x |> f(a)' desugars strictly to 'f(x, a)'.",
    ],
    code: "nyis 10 // 3, 10 % 3, 10 / 4\nnyis (7 moloyo 3) kod (ok miriambo)\nnyis \"Ber \" * 3\nnyis [1, 2, 3, 4] |> lok_chien()",
    target: "main",
  },
  {
    id: "collections",
    category: "types",
    title: "5. Collections: Lists, Maps, Immutable Tuples & Sets",
    dholuoKeywords: "jolist [..] · mep {k:v} · tuple (a,b) · kanyakla {a,b} · kwan · medi · wach · nigi",
    grammar: "List ::= '[' Expr,* ']' | Map ::= '{' (Expr ':' Expr),* '}' | Tuple ::= '(' Expr ',' Expr,* ')' | Set ::= '{' Expr,+ '}' | kanyakla()",
    summary: "Four first-class collection primitives with strict bounds, insertion order preservation, and algebraic operations.",
    rules: [
      "Lists ('[...]') and Tuples ('(a, b)' or '()') use 0-based strict indexing; out-of-bounds or negative indices raise immediate runtime errors (no silent wrap).",
      "Maps ('{k: v}') restrict keys to namba_lilo, wach, or tuples of valid keys; reading a missing key raises an error—check first with nigi(m, key).",
      "Empty literal '{}' is ALWAYS an empty map; construct an empty set via kanyakla() or set literals with >=1 element '{1, 2}'.",
      "Operators: list+list concatenates; tuple+tuple concatenates; set | & - ^ perform union, intersection, difference, and symmetric difference.",
    ],
    code: "ket xs = [10, 20]\nmedi(xs, 30)\nket m = {\"a\": 1, \"b\": 2}\nket s1 = {1, 2, 3} | {3, 4}\nket pair = (\"ok\", adier)\nnyis kwan(xs), wach(m), nigi(m, \"b\"), s1, pair",
    target: "main",
  },
  {
    id: "cond",
    category: "control",
    title: "6. Conditionals & Algorithmic Branches (A)",
    dholuoKeywords: "ka · nyiso · to · to ka / to nyiso",
    grammar: "IfStmt ::= ('ka' | 'nyiso') Expr ':' Block ('to' ':' Block | 'to' IfStmt)?",
    summary: "Both idiomatic 'ka' and algorithmic 'nyiso' branch deterministically into SSA join blocks with phi merge nodes.",
    rules: [
      "Condition expression MUST evaluate to a boolean (adier or miriambo); non-bool conditions raise a runtime type error.",
      "Single-statement inline bodies are allowed after ':' (e.g., 'ka x == 0: dok 1'); multi-statement bodies require an indented block.",
      "Chain multiple branches with 'to ka <cond>:' or 'to nyiso <cond>:'; terminate with an optional fallback 'to:'.",
      "Every 'nyiso'/'ka' branch lowers cleanly to 'nyiso.then', 'nyiso.else', and 'nyiso.join' SSA blocks.",
    ],
    code: "ket score = 85\nnyiso score moloyo 90:\n    nyis \"A\"\nto ka score moloyo 75:\n    nyis \"B\"\nto:\n    nyis \"C\"",
    target: "main",
  },
  {
    id: "loops",
    category: "control",
    title: "7. Loops, Sequence Blocks & Iteration Control (A)",
    dholuoKeywords: "chwech · kinde · kendo N sa · kuom · dwoko · e · tong · wuok · dhi_nyime",
    grammar: "Loop ::= 'kinde' Expr ':' Block | 'kendo' Expr 'sa'? ':' Block | ('kuom'|'dwoko') IDENT 'e' Expr ':' Block | 'chwech' IDENT? ':' Block",
    summary: "Four structured control forms—chwech sequence blocks, condition loops, fixed-count repeat loops, and snapshot/stream iteration—all SSA-lowered.",
    rules: [
      "'chwech [label]:' creates a scoped lexical sequence block lowered into its own named SSA basic block.",
      "'kendo N sa:' repeats N times (N must be non-negative int; <=0 runs zero times); 'kinde cond:' evaluates cond before each iteration.",
      "'kuom x e col:' / 'dwoko x e col:' iterate lists, tuples, strings, sets, map keys, or lazy 'miyo' streams with snapshot safety for finite collections.",
      "'wuok' (break) exits the innermost loop and cleanly closes active streams; 'dhi_nyime' (continue) jumps to the loop header (using either outside a loop is a compile error).",
    ],
    code: "chwech accum:\n    ket total = 0\n    dwoko i e tong(6):\n        ka i == 2: dhi_nyime\n        ka i == 5: wuok\n        total = total + i\n    nyis \"total =\", total",
    target: "main",
  },
  {
    id: "funcs",
    category: "core",
    title: "8. Functions, Defaults, Generics, Overloading & Call-Depth",
    dholuoKeywords: "tich · [T] · -> Type · dok · Param Defaults",
    grammar: "FuncDef ::= 'tich_machiegni'? 'tich' IDENT ('[' IDENT,+ ']')? '(' Param,* ')' ('->' Type)? ':' Block",
    summary: "First-class lexically scoped functions with trailing default arguments, generic type parameters [T], and explicit return annotations.",
    rules: [
      "Default parameter values ('b = 0') may only appear after non-default parameters; expressions for defaults evaluate fresh on every call.",
      "Functions without an executed 'dok' (return) statement implicitly evaluate to 'onge' (null); 'dok' with no expression also returns 'onge'.",
      "Generic type parameters ('tich id[T](x: T) -> T:') are parsed into the AST and checked alongside static arity verification.",
      "Unbounded recursion is safely guarded by a deterministic call-depth limit on both Interpreter and Bytecode VM.",
    ],
    code: "tich romo[T](x: T) -> T:\n    dok x\n\ntich greet(name: wach, prefix = \"Ber\") -> wach:\n    dok prefix + \", \" + name\n\nnyis romo(42), greet(\"Abuya\")",
    target: "main",
  },
  {
    id: "bitonal",
    category: "abuya",
    title: "9. Phase 1 Morphological Semantics: Explicit Ownership & Linguistic Metadata",
    dholuoKeywords: "^value · &value · &!value · !{ler, lok, nyis, neno, sim, mbui, kanyo, rieko} · ATR & Tone Metadata",
    grammar: "Morph ::= '^' | '&' | '&!'   |   Effect ::= '!{' ('ler'|'lok'|'nyis'|'neno'|'sim'|'mbui'|'kanyo'|'rieko'|'sawa'|'piny'|'keth'),* '}'",
    summary: "Phase 1 separates genuine Dholuo ATR/tone linguistics from formal compiler semantics: ownership (^, &, &!) and effects (!{...}) are explicitly marked in syntax.",
    rules: [
      "ATR-positive and ATR-negative allomorphs resolve to the exact same canonical keyword and never silently alter mutability.",
      "Lexical tone is preserved as optional pronunciation/linguistic metadata only; parsing never depends on tone diacritics.",
      "^value transfers ownership (Owned); &value creates a shared immutable borrow; &!value creates an exclusive mutable borrow.",
      "!{ler}, !{lok}, !{nyis}, !{neno}, !{sim}, !{mbui}, !{kanyo}, !{rieko} declare explicit effect permissions checked statically.",
    ],
    code: "kido Duoko<T, E> = Yie(T) | Ketho(E);\n\ntich check_id(&item: Wach) -> Duoko<Namba64, Wach> !{ler} {\n    chwech ^res = Yie(42);\n    dwoko nyiso res {\n        Yie(v) => v,\n        Ketho(err) => 0,\n    };\n}",
    target: "main",
  },
  {
    id: "yield-streams",
    category: "abuya",
    title: "10. Lazy Yield Coroutines & Backpressure Streams (Y)",
    dholuoKeywords: "miyo · kaw(stream, n) · tem/gikone cleanup",
    grammar: "YieldStmt ::= 'miyo' Expr?   |   StreamConsumer ::= 'kuom'/'dwoko' x 'e' stream ':' | 'kaw' '(' stream ',' n ')'",
    summary: "Any function body containing 'miyo' compiles to a lazy, pull-driven cooperative coroutine returning an AbuyaStream with guaranteed cleanup.",
    rules: [
      "Execution inside a generator suspends at each 'miyo value' with zero eager buffering, enforcing natural producer-consumer backpressure.",
      "Streams are single-pass iterables composable with '|>', 'kaw(n)', 'yiero(fn)', 'loko_gi(fn)', 'chok()', or 'kuom'/'dwoko' loops.",
      "When a consumer stops early (via 'kaw(n)' reaching limit or 'wuok' in a loop), the runtime injects stream closure so 'gikone' blocks ALWAYS run.",
      "Using 'miyo' outside a function definition is a compile-time semantic error.",
    ],
    code: "ket cleaned = []\ntich gen_nums():\n    tem:\n        ket i = 1\n        kinde adier:\n            miyo i\n            i = i + 1\n    gikone:\n        medi(cleaned, \"closed\")\n\nnyis gen_nums() |> kaw(4) |> chok()\nnyis cleaned",
    target: "main",
  },
  {
    id: "pipelines",
    category: "abuya",
    title: "11. Unified Data Pipelines & Stream Combinators (U)",
    dholuoKeywords: "|> · yiero · loko_gi · kaw · chok · chwech",
    grammar: "PipeExpr ::= Expr '|>' CallExpr   |   Expr '|>' FuncExpr   (left-associative, precedence 1)",
    summary: "Thread lists, tuples, strings, sets, or lazy 'miyo' streams through declarative stages with zero intermediate allocation overhead.",
    rules: [
      "'lhs |> fn(b, c)' passes lhs as the FIRST argument: 'fn(lhs, b, c)'; 'lhs |> fn' passes 'fn(lhs)'.",
      "yiero(seq, pred) filters elements; loko_gi(seq, fn) transforms elements; kaw(seq, n) takes first n items (and closes streams); chok(seq) realizes into a list.",
      "yiero and loko_gi preserve laziness when given an AbuyaStream, chaining yield stages demand-driven without building temporary lists.",
      "chwech(seq) converts any finite iterable or stream into a sequence snapshot list.",
    ],
    code: "tich is_even(n): dok n % 2 == 0\ntich square(n): dok n * n\n\nket res = tong(10) |> yiero(is_even) |> loko_gi(square) |> kaw(3) |> chok()\nnyis res",
    target: "main",
  },
  {
    id: "oop",
    category: "control",
    title: "12. Classes, Constructors, Inheritance & Interfaces",
    dholuoKeywords: "kido_gik · chik_tich · init · self · luwo_chik_mar",
    grammar: "Class ::= 'kido_gik' IDENT ('(' IDENT,+ ')')? ':' ClassBody   |   Interface ::= 'chik_tich' IDENT ':' MethodSig+",
    summary: "Single-inheritance classes with explicit 'self', optional 'init' constructor, and compile/definition-time structural interface checking.",
    rules: [
      "Methods receive the instance as explicit first parameter 'self'; constructor method must be named 'init(self, ...)'.",
      "Calling ClassName(args...) allocates an instance, runs 'init' if present (inherited or own), and forbids non-null return from 'init'.",
      "A class's parent list '(' Base, Iface1, ... ')' allows at most ONE parent 'kido_gik' plus zero or more 'chik_tich' interfaces.",
      "Interface conformance (missing methods or parameter arity mismatch) fails when the class is defined; check dynamically with luwo_chik_mar(obj, Iface).",
    ],
    code: "chik_tich Printable:\n    tich format(self)\n\nkido_gik Point(Printable):\n    tich init(self, x, y):\n        self.x = x\n        self.y = y\n    tich format(self):\n        dok \"(\" + lok_wach(self.x) + \", \" + lok_wach(self.y) + \")\"\n\nket pt = Point(3, 4)\nnyis pt.format(), luwo_chik_mar(pt, Printable)",
    target: "main",
  },
  {
    id: "match",
    category: "control",
    title: "13. Structural Pattern Matching",
    dholuoKeywords: "pimo · kaka_ni · _ · | (alternatives)",
    grammar: "Match ::= 'pimo' Expr ':' ('kaka_ni' Pattern ':' Block)+   |   Pattern ::= Literal | '_' | IDENT | '[' Pat,* ']' | '(' Pat,* ')' | Pat '|' Pat",
    summary: "Match scalar literals, wildcards, bindings, nested lists/tuples, and OR-alternatives destructuring values into arm scopes.",
    rules: [
      "Arms test top-to-bottom; the first matching 'kaka_ni' pattern executes its block, binding captured names in an arm-local scope.",
      "Wildcard '_' matches any value without creating a variable binding.",
      "Alternative patterns 'kaka_ni 1 | 2 | 3:' succeed if any sub-pattern matches (sub-patterns must bind the same names consistently).",
      "Falling through with no matching arm is valid and behaves as a no-op.",
    ],
    code: "ket evt = (\"point\", [10, 20])\npimo evt:\n    kaka_ni (\"zero\", _):\n        nyis \"origin\"\n    kaka_ni (\"point\", [x, y]):\n        nyis \"coords:\", x, y\n    kaka_ni _:\n        nyis \"unknown\"",
    target: "main",
  },
  {
    id: "errors",
    category: "control",
    title: "14. Exceptions, Stack Unwinding & Finally Guarantees",
    dholuoKeywords: "tem · kawo · chiw · gikone",
    grammar: "Try ::= 'tem' ':' Block ('kawo' IDENT? ':' Block)? ('gikone' ':' Block)?   |   Throw ::= 'chiw' Expr",
    summary: "Structured exception handling with arbitrary thrown values, runtime error catching, and guaranteed 'gikone' cleanup.",
    rules: [
      "A 'tem:' block must have at least one 'kawo [err]:' handler or a 'gikone:' finally block.",
      "'kawo err:' intercepts both explicit 'chiw val' values and runtime errors (as error message strings); compile-time syntax/semantic errors are not caught.",
      "'gikone:' ALWAYS executes whether control exits normally, via 'kawo', via 'chiw', via 'dok' (return), or via 'wuok'/'dhi_nyime'.",
      "Control flow (e.g. 'dok' inside 'gikone') overrides pending unwinding cleanly across both Interpreter and Bytecode VM.",
    ],
    code: "tich safe_div(a, b):\n    tem:\n        nyiso b == 0:\n            chiw \"pogo gi onge\"\n        dok a // b\n    kawo err:\n        nyis \"kawo:\", err\n        dok 0\n    gikone:\n        nyis \"gikone orumo\"\n\nnyis safe_div(10, 0)",
    target: "main",
  },
  {
    id: "modules",
    category: "core",
    title: "15. Modules, Relative File Imports & Capability Sandbox",
    dholuoKeywords: "kel · kaka · @math · @stats · @string · @json · @sqlite · @fs · @net",
    grammar: "Import ::= 'kel' STRING ('kaka' IDENT)?",
    summary: "Import standard '@...' libraries or relative '.abu' files cached per resolved canonical path.",
    rules: [
      "File paths resolve relative to the importing file's directory; circular imports are detected and rejected immediately.",
      "If 'kaka alias' is omitted, alias defaults to the basename without '@'/'.abu' extension.",
      "Native '@fs' and '@net' (and HTTP endpoints in '@node') require explicit CLI capabilities: --allow-fs (--yie-fayil) and --allow-net (--yie-mbui).",
      "'@sqlite' supports in-memory ':memory:' databases and parameterized exec/query calls safely.",
    ],
    code: "kel \"@math\" kaka m\nkel \"@stats\" kaka st\nkel \"@json\" kaka js\n\nket payload = js.dump({\"mean\": st.mean([4, 8, 12]), \"root\": m.sqrt(49)})\nnyis payload",
    target: "main",
  },
  {
    id: "concurrency",
    category: "concurrency",
    title: "16. Async/Await, Channels, Actors, @node & Data-Race Protection (U+A)",
    dholuoKeywords: "tich_machiegni · rit_nyaka · cwako_tich · riwo_tich · yo_oro · ja_tich · or_ni · yud_ka · @node · kiful_tich",
    grammar: "Async ::= 'tich_machiegni' FuncDef   |   Await ::= 'rit_nyaka' Expr   |   Actor ::= ja_tich(fn, state?)",
    summary: "Structured concurrency combining Tasks, bounded deadlock-detecting Channels, isolated Mailbox Actors, and runtime Data-Race protection.",
    rules: [
      "'tich_machiegni tich f():' returns a Task handle; 'rit_nyaka task' or 'rit_nyaka [t1, t2]' awaits single or multiple concurrent tasks.",
      "ja_tich(fn, initState?) accepts 1-arg handlers fn(msg) OR 2-arg stateful handlers fn(state, msg) returning (newState, reply). Communicate via or_ni (tell) & yud_ka (ask).",
      "@node.register(name, actor_or_url) / node.resolve(name) unify local actors and remote HTTP node endpoints behind the same yud_ka/or_ni primitives.",
      "Runtime ConcurrencyTracker detects unsynchronized multi-task mutation of shared variables, lists, maps, sets, or instances and raises 'data race detected' unless guarded by kiful_tich() (.lor()/.yaw()/.tiyo_gi()).",
    ],
    code: "kel \"@node\" kaka node\n\ntich counter(state, delta):\n    ket nxt = state + delta\n    dok (nxt, nxt)\n\nket act = ja_tich(counter, 100)\nnode.register(\"ctr\", act)\nnyis yud_ka(node.resolve(\"ctr\"), 25), yud_ka(act, 5)\nnode.stop(\"ctr\")",
    target: "main",
  },
  {
    id: "science-gpu",
    category: "science",
    title: "17. Bioinformatics, N-D Tensors, Neural Networks & WebGPU/WGSL",
    dholuoKeywords: "@bio · @linalg · @ml · @gpu",
    grammar: "bio.align(a, b) | bio.parse_fastq(txt) | la.tensor_zeros([r, c]) | ml.mlp_create([in, h, out], lr) | gpu.wgsl_shader(op)",
    summary: "Built-in scientific stack for genomics, phylogenetics, tensor algebra, neural training, and WGSL compute kernel execution.",
    rules: [
      "@bio provides FASTA/FASTQ parsing (parse_fastq, fastq_stats, fastq_filter), Needleman-Wunsch (align) & Smith-Waterman (align_local), and UPGMA / Neighbor-Joining Newick trees.",
      "@linalg supports arbitrary N-dimensional tensors (tensor_zeros, tensor_ones, tensor_add, tensor_sub, tensor_mul, tensor_relu, tensor_reshape), matmul, and linear solver solve(A, b).",
      "@ml provides linear regression, K-means clustering, cosine similarity, and backpropagation MLP networks (mlp_create, mlp_train, mlp_predict, mlp_accuracy).",
      "@gpu runs SIMD/Float64Array kernels and generates/executes WGSL '@compute @workgroup_size(64)' shaders in Node and via WebGPU hardware in the playground.",
    ],
    code: "kel \"@bio\" kaka bio\nkel \"@linalg\" kaka la\nkel \"@gpu\" kaka gpu\n\nnyis bio.align(\"GATTACA\", \"GCATGCU\")\nnyis la.tensor_relu([[-2, 3], [0, -1]])\nnyis gpu.tensor_add([1, 2, 3], [4, 5, 6])",
    target: "main",
  },
  {
    id: "arch-tooling",
    category: "tooling",
    title: "18. Architecture Sandboxing, SSA/LLVM/WASM Targets, Browser Compiler & Tests",
    dholuoKeywords: "@arch · @test · abuya ssa · abuya ger · Browser Compiler · test_* · pim_*",
    grammar: "TestFn ::= 'tich' ('test_' | 'pim_') IDENT '(' ')' ':' Block",
    summary: "Deterministic architecture inspection (@arch), multi-target native/SSA/WebAssembly backends, browser compilation, and @test test suites.",
    rules: [
      "@arch exposes active capabilities (arch.capabilities(), arch.has_cap, arch.require), supported compilation targets (wasm, c, llvm, ssa, vm), and runtime invariants.",
      "'abuya ssa FILE.abu' emits full Static Single-Assignment CFG with basic block predecessors, phi nodes, and bi-tonal annotations.",
      "The in-browser compiler (WASM, WAT, SSA, C99, LLVM IR) compiles and executes numeric/control programs client-side with zero server calls.",
      "Functions prefixed 'test_*' or 'pim_*' in tests.abu / *.test.abu run automatically under 'Run Tests' / 'abuya pim' with full shared global scope from main.abu.",
    ],
    code: "kel \"@test\" kaka test\nkel \"@arch\" kaka arch\n\ntich pim_abuya_arch():\n    test.assert_contains(arch.targets(), \"wasm\")\n    test.assert_contains(arch.targets(), \"llvm\")\n    test.assert_contains(arch.targets(), \"ssa\")\n    test.assert_eq(2 + 3 * 4, 14)",
    target: "tests",
  },
];

function loadDocsPayload() {
  const raw = JSON.parse(fs.readFileSync(VOCAB_PATH, "utf-8")) as {
    disclaimer?: string;
    status?: string;
    entries: Array<Record<string, unknown>>;
    builtins?: Array<Record<string, unknown>>;
    stdlib_terms?: Array<Record<string, unknown>>;
    phase1_spec_registry?: Record<string, unknown>;
  };
  const entries = raw.entries ?? [];
  const builtins = raw.builtins ?? [];
  const stdlib_terms = raw.stdlib_terms ?? [];
  return {
    disclaimer:
      raw.disclaimer ??
      "Authentic Dholuo programming terminology for the Abuya language.",
    status: raw.status ?? "",
    counts: {
      entries: entries.length,
      builtins: builtins.length,
      stdlib_terms: stdlib_terms.length,
      total: entries.length + builtins.length + stdlib_terms.length,
    },
    entries,
    builtins,
    stdlib_terms,
    phase1_spec_registry: raw.phase1_spec_registry ?? null,
    syntaxGuides: SYNTAX_GUIDES,
  };
}

const DEFAULT_TEST_TEMPLATE = [
  'kel "@test" kaka test',
  "",
  "tich test_example():",
  "    test.assert_eq(1 + 1, 2)",
].join("\n");

const PAGE = `<!doctype html>
<meta charset=utf-8>
<title>Abuya — A Dholuo-Inspired Programming Language</title>
<meta name="description" content="Abuya — A Dholuo-Inspired Programming Language playground, compiler diagnostics, automated testing, and Dholuo reference guide">
<meta property="og:title" content="Abuya">
<meta property="og:description" content="Abuya — A Dholuo-Inspired Programming Language playground, test runner, and Dholuo documentation viewer">
<style>
  *{box-sizing:border-box}
  body{font:15px/1.5 system-ui,-apple-system,sans-serif;margin:0 auto;padding:1.25rem;max-width:76rem;color:#0f172a;background:#fff}
  h1{margin:0 0 .6rem;font-size:1.45rem;font-weight:700;letter-spacing:-.01em}
  .controls{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.5rem}
  select,button,input[type=search]{font:inherit;font-size:13px;padding:.38rem .7rem;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#0f172a}
  select,button{cursor:pointer}
  button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #0f766e;outline-offset:1px}
  button.primary{background:#0f172a;color:#fff;border-color:#0f172a;font-weight:600}
  button.primary:hover{background:#1e293b}
  button.test-btn{background:#0f766e;color:#fff;border-color:#0f766e;font-weight:600}
  button.test-btn:hover{background:#0d9488}
  button.subtle{font-size:12px;padding:.24rem .55rem;background:#f8fafc}
  button.subtle:hover{background:#f1f5f9}
  button.docs-toggle{margin-left:auto;background:#f8fafc;font-weight:600}
  button.docs-toggle:hover{background:#f1f5f9}
  #lesson{margin:.25rem 0 .75rem;font-size:13px;color:#475569}
  .workspace{display:grid;grid-template-columns:1fr 1fr;gap:.85rem}
  @media(max-width:880px){.workspace{grid-template-columns:1fr}}
  .pane{border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#f8fafc;display:flex;flex-direction:column}
  .pane-head{display:flex;align-items:center;justify-content:space-between;padding:.4rem .65rem;background:#f1f5f9;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:600;color:#334155}
  .pane-sub{font-weight:400;color:#64748b;margin-left:.35rem}
  #editor,#test-editor{width:100%;height:20rem}
  .toolbar{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin:.75rem 0}
  .hint{font-size:12px;color:#475569}
  .results{margin-top:.75rem;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;display:none}
  .results.visible{display:block}
  .results-head{display:flex;justify-content:space-between;align-items:center;padding:.55rem .8rem;font-size:13px;font-weight:600;border-bottom:1px solid #e2e8f0;background:#f8fafc}
  .results-head.pass{background:#ecfdf5;color:#065f46;border-bottom-color:#a7f3d0}
  .results-head.fail{background:#fef2f2;color:#991b1b;border-bottom-color:#fecaca}
  .results-head.empty{background:#fffbeb;color:#92400e;border-bottom-color:#fde68a}
  .test-list{list-style:none;margin:0;padding:0}
  .test-item{padding:.55rem .8rem;border-bottom:1px solid #f1f5f9;font-size:13px}
  .test-item:last-child{border-bottom:none}
  .test-item.clickable{cursor:pointer}
  .test-item.clickable:hover{background:#f8fafc}
  .test-row{display:flex;align-items:center;justify-content:space-between;gap:.5rem}
  .test-left{display:flex;align-items:center;gap:.5rem;min-width:0}
  .test-status{font-size:11px;font-weight:700;letter-spacing:.04em}
  .test-status.pass{color:#047857}
  .test-status.fail{color:#b91c1c}
  .test-name{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;color:#0f172a}
  .test-meta{font-size:12px;color:#64748b;white-space:nowrap}
  .test-detail{margin-top:.35rem;padding:.45rem .6rem;background:#fef2f2;border-left:3px solid #ef4444;border-radius:3px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#7f1d1d;white-space:pre-wrap}
  .test-diff{margin-top:.25rem;color:#334155}
  .test-hint{margin-top:.25rem;color:#475569;font-family:system-ui,-apple-system,sans-serif}
  .test-out{margin-top:.3rem;padding:.35rem .55rem;background:#f1f5f9;border-radius:3px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#334155;white-space:pre-wrap}
  pre#out{background:#f1f5f9;border:1px solid #e2e8f0;border-radius:6px;padding:.65rem .8rem;white-space:pre-wrap;font-size:13px;min-height:2.2rem;margin:.75rem 0 0}

  /* Visual Debugger Component */
  button.dbg-btn{background:#b45309;color:#fff;border-color:#b45309;font-weight:600}
  button.dbg-btn:hover{background:#92400e}
  button:disabled{opacity:.45;cursor:not-allowed}
  .dbg-panel{margin-top:.75rem;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#fff;display:none}
  .dbg-panel.visible{display:block}
  .dbg-bar{display:flex;align-items:center;justify-content:space-between;gap:.65rem;flex-wrap:wrap;padding:.55rem .8rem;background:#fffbeb;border-bottom:1px solid #fde68a}
  .dbg-bar.finished{background:#ecfdf5;border-bottom-color:#a7f3d0}
  .dbg-bar.error{background:#fef2f2;border-bottom-color:#fecaca}
  .dbg-actions{display:flex;gap:.35rem;align-items:center;flex-wrap:wrap}
  .dbg-actions button{display:inline-flex;align-items:center;gap:.3rem;font-size:12px;padding:.3rem .6rem;background:#fff;border-color:#cbd5e1}
  .dbg-actions button:hover:not(:disabled){background:#f8fafc;border-color:#94a3b8}
  .dbg-actions button.dbg-stop{color:#991b1b;border-color:#fecaca}
  .dbg-actions button.dbg-stop:hover{background:#fef2f2}
  .dbg-status{font-size:12px;color:#334155;font-weight:500}
  .dbg-scrubber-row{display:flex;align-items:center;gap:.65rem;padding:.45rem .8rem;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569}
  .dbg-scrubber-row input[type=range]{flex:1;min-width:8rem;accent-color:#b45309;cursor:pointer}
  .dbg-grid{display:grid;grid-template-columns:1.35fr 1fr;gap:0}
  @media(max-width:880px){.dbg-grid{grid-template-columns:1fr}}
  .dbg-col{padding:.75rem .85rem;min-width:0}
  .dbg-col+.dbg-col{border-left:1px solid #e2e8f0}
  @media(max-width:880px){.dbg-col+.dbg-col{border-left:none;border-top:1px solid #e2e8f0}}
  .dbg-sec-title{margin:0 0 .5rem;font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.04em}
  .dbg-scope{margin-bottom:.75rem}
  .dbg-scope:last-child{margin-bottom:0}
  .dbg-scope-name{font-size:12px;font-weight:700;color:#0f172a;padding:.2rem 0;border-bottom:1px solid #e2e8f0;margin-bottom:.3rem}
  .dbg-var-list{list-style:none;margin:0;padding:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
  .dbg-var-item{padding:.22rem .35rem;border-left:2px solid transparent;border-radius:2px}
  .dbg-var-item.changed{background:#fef3c7;border-left-color:#d97706}
  .dbg-var-row{display:flex;align-items:baseline;justify-content:space-between;gap:.5rem}
  .dbg-var-left{display:flex;align-items:baseline;gap:.35rem;min-width:0;flex:1}
  .dbg-var-toggle{background:none;border:none;padding:0;width:1rem;font-size:11px;color:#64748b;cursor:pointer;flex-shrink:0;text-align:center}
  .dbg-var-name{font-weight:600;color:#6d28d9}
  .dbg-var-eq{color:#94a3b8}
  .dbg-var-val{color:#0f172a;word-break:break-word}
  .dbg-var-type{font-size:11px;color:#64748b;white-space:nowrap;font-family:system-ui,-apple-system,sans-serif}
  .dbg-var-children{list-style:none;margin:.15rem 0 .15rem 1.1rem;padding-left:.5rem;border-left:1px solid #e2e8f0}
  .dbg-stack-list,.dbg-bp-list{list-style:none;margin:0 0 .85rem;padding:0;font-size:12px}
  .dbg-stack-item,.dbg-bp-item{display:flex;align-items:center;justify-content:space-between;padding:.28rem .45rem;border-radius:4px;cursor:pointer;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .dbg-stack-item:hover,.dbg-bp-item:hover{background:#f1f5f9}
  .dbg-stack-item.top{background:#fef3c7;font-weight:600}
  .dbg-bp-remove{border:none;background:transparent;color:#991b1b;font-weight:700;padding:0 .3rem;cursor:pointer;font-size:13px}
  .dbg-out-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;padding:.45rem .6rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;white-space:pre-wrap;min-height:2.2rem;max-height:10rem;overflow-y:auto;color:#0f172a}
  .dbg-err-box{margin-top:.55rem;padding:.45rem .6rem;background:#fef2f2;border-left:3px solid #ef4444;border-radius:3px;font-size:12px;color:#7f1d1d;white-space:pre-wrap}
  .dbg-empty{font-size:12px;color:#64748b;margin:0 0 .75rem}

  /* Monaco Debugger Decorations */
  .abuya-dbg-line{background:rgba(251,191,36,0.22)!important}
  .abuya-dbg-err-line{background:rgba(239,68,68,0.18)!important}
  .abuya-dbg-glyph{width:0;height:0;margin:4px 0 0 4px;border-top:6px solid transparent;border-bottom:6px solid transparent;border-left:9px solid #d97706}
  .abuya-bp-glyph{width:10px;height:10px;margin:5px 0 0 4px;border-radius:50%;background:#dc2626;box-shadow:0 0 0 2px rgba(220,38,38,0.22)}

  /* Documentation Viewer Component */
  .docs{margin-top:1.75rem;border-top:2px solid #e2e8f0;padding-top:1.25rem}
  .docs.collapsed .docs-body{display:none}
  .docs-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;margin-bottom:.75rem}
  .docs-title{margin:0;font-size:1.15rem;font-weight:700;color:#0f172a}
  .docs-counts{font-size:12px;color:#475569;margin-top:.15rem}
  .docs-disclaimer{margin:.35rem 0 0;font-size:12px;color:#475569;font-style:italic}
  .docs-tabs{display:flex;gap:.25rem;padding:.25rem;background:#f1f5f9;border-radius:6px;width:fit-content;flex-wrap:wrap;margin-bottom:.85rem}
  .docs-tab{border:none;background:transparent;padding:.38rem .75rem;font-size:13px;font-weight:500;color:#475569;border-radius:4px}
  .docs-tab:hover{color:#0f172a}
  .docs-tab.active{background:#fff;color:#0f172a;font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,.08)}
  .docs-filters{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.85rem}
  .docs-search{min-width:16rem;flex:1;max-width:26rem}
  .filter-seg{display:flex;gap:.2rem;flex-wrap:wrap}
  .filter-btn{font-size:12px;padding:.3rem .6rem;border:1px solid #e2e8f0;background:#fff;color:#475569;border-radius:4px}
  .filter-btn.active{background:#0f172a;color:#fff;border-color:#0f172a}
  .syntax-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(26rem,1fr));gap:1rem}
  .syntax-card{border:1px solid #e2e8f0;border-radius:6px;padding:.95rem 1.05rem;background:#fff;display:flex;flex-direction:column;gap:.55rem}
  .syntax-card-head{display:flex;justify-content:space-between;align-items:flex-start;gap:.5rem}
  .syntax-card h3{margin:0;font-size:14px;font-weight:700;color:#0f172a}
  .syntax-kw{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#6d28d9;margin-top:.15rem}
  .syntax-grammar{padding:.38rem .55rem;background:#f5f3ff;border-left:3px solid #6d28d9;border-radius:3px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:#4c1d95;overflow-x:auto;white-space:pre-wrap;word-break:break-word}
  .syntax-desc{margin:0;font-size:13px;color:#334155}
  .syntax-rules{margin:0;padding-left:1.15rem;font-size:12.5px;line-height:1.45;color:#334155;display:flex;flex-direction:column;gap:.2rem}
  .syntax-code{margin:0;padding:.55rem .7rem;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;overflow-x:auto;color:#0f172a;white-space:pre}
  .vocab-table-wrap{border:1px solid #e2e8f0;border-radius:6px;overflow-x:auto;background:#fff}
  table.vocab-table{width:100%;border-collapse:collapse;font-size:13px;text-align:left}
  table.vocab-table th{background:#f8fafc;color:#475569;font-weight:600;font-size:12px;padding:.55rem .75rem;border-bottom:1px solid #e2e8f0;white-space:nowrap}
  table.vocab-table td{padding:.55rem .75rem;border-bottom:1px solid #f1f5f9;vertical-align:top}
  table.vocab-table tr:last-child td{border-bottom:none}
  table.vocab-table tr:hover td{background:#f8fafc}
  .term-dholuo{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#6d28d9}
  .term-aliases{display:block;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#0f766e;margin-top:.15rem}
  .term-meta{font-size:12px;color:#64748b}
  .term-status-impl{font-size:12px;font-weight:600;color:#047857}
  .term-status-prop{font-size:12px;color:#64748b}
  .term-example{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#0f172a;white-space:pre-wrap}
  .docs-empty{padding:1.25rem;text-align:center;color:#64748b;font-size:13px}

  /* Ndik Linter Panel */
  button.ndik-btn{background:#4338ca;color:#fff;border-color:#4338ca;font-weight:600;white-space:nowrap}
  button.ndik-btn:hover{background:#3730a3}
  button.vm-btn{background:#334155;color:#fff;border-color:#334155;font-weight:600;white-space:nowrap}
  button.vm-btn:hover{background:#1e293b}
  button.wasm-btn{background:#0369a1;color:#fff;border-color:#0369a1;font-weight:600;white-space:nowrap}
  button.wasm-btn:hover{background:#075985}
  button.nyis-btn{background:#0f766e;color:#fff;border-color:#0f766e;font-weight:600;white-space:nowrap}
  button.nyis-btn:hover{background:#115e59}
  .ndik-panel{margin-top:.75rem;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#fff;display:none}
  .ndik-panel.visible{display:block}
  .ndik-head{display:flex;justify-content:space-between;align-items:center;padding:.55rem .8rem;font-size:13px;font-weight:600;border-bottom:1px solid #e2e8f0;background:#f8fafc}
  .ndik-head.pass{background:#ecfdf5;color:#065f46;border-bottom-color:#a7f3d0}
  .ndik-head.warn{background:#fffbeb;color:#92400e;border-bottom-color:#fde68a}
  .ndik-head.fail{background:#fef2f2;color:#991b1b;border-bottom-color:#fecaca}
  .ndik-list{list-style:none;margin:0;padding:0}
  .ndik-item{padding:.55rem .8rem;border-bottom:1px solid #f1f5f9;font-size:13px;cursor:pointer}
  .ndik-item:hover{background:#f8fafc}
  .ndik-item:last-child{border-bottom:none}
  .ndik-meta{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#475569;margin-right:.45rem}
  .ndik-sug{margin-top:.2rem;font-size:12px;color:#0f766e}

  /* Nyis D3 Visualization Panel */
  .nyis-panel{margin-top:.75rem;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#fff;display:none}
  .nyis-panel.visible{display:block}
  .nyis-head{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap;padding:.6rem .85rem;background:#f8fafc;border-bottom:1px solid #e2e8f0}
  .nyis-title-wrap h2{margin:0;font-size:14px;font-weight:700;color:#0f172a}
  .nyis-sub{font-size:12px;color:#64748b}
  .nyis-controls{display:flex;align-items:center;gap:.55rem;flex-wrap:wrap}
  .nyis-kuom-label{font-size:12px;font-weight:600;color:#334155;white-space:nowrap}
  .nyis-swatches{display:inline-flex;align-items:center;gap:3px;padding:3px 6px;border:1px solid #e2e8f0;border-radius:4px;background:#fff}
  .nyis-swatch{width:10px;height:10px;border-radius:2px;display:inline-block}
  .nyis-summary{display:flex;gap:1.5rem;flex-wrap:wrap;padding:.5rem .85rem;border-bottom:1px solid #e2e8f0;font-size:12px;color:#334155;font-variant-numeric:tabular-nums;background:#fff}
  .nyis-summary strong{color:#0f172a}
  .nyis-vars-bar{display:flex;gap:.35rem;flex-wrap:wrap;padding:.5rem .85rem;border-bottom:1px solid #e2e8f0;background:#f8fafc;align-items:center}
  .nyis-var-btn{display:inline-flex;align-items:center;gap:.35rem;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:.22rem .55rem;border:1px solid #cbd5e1;border-radius:4px;background:#fff;color:#0f172a;white-space:nowrap}
  .nyis-var-btn.off{opacity:.42;background:#f1f5f9}
  .nyis-var-dot{width:8px;height:8px;border-radius:50%;display:inline-block}
  .nyis-body{padding:.85rem;display:flex;flex-direction:column;gap:1rem;position:relative}
  .nyis-chart-block h3{margin:0 0 .4rem;font-size:12px;font-weight:700;color:#334155;text-transform:uppercase;letter-spacing:.04em}
  .nyis-svg-wrap{width:100%;overflow-x:auto;border:1px solid #e2e8f0;border-radius:4px;background:#fff}
  .nyis-empty{padding:1.25rem;text-align:center;color:#64748b;font-size:13px}
  .nyis-tooltip{position:fixed;pointer-events:none;background:#0f172a;color:#f8fafc;padding:.45rem .65rem;border-radius:4px;font-size:12px;line-height:1.4;z-index:9999;display:none;max-width:20rem;box-shadow:0 4px 12px rgba(15,23,42,.22);font-variant-numeric:tabular-nums}
</style>
<h1>Abuya playground</h1>
<div class="controls">
  <select id=lang aria-label="Language"><option value=en>English</option><option value=luo>Dholuo</option></select>
  <select id=ex aria-label="Example program"></select>
  <button type="button" class="docs-toggle" id="toggle-docs" aria-expanded="true">Hide Reference Guide</button>
</div>
<p id=lesson></p>
<div class="workspace">
  <div class="pane">
    <div class="pane-head">
      <span>Code <span id="main-file-label" class="pane-sub">main.abu · click gutter for breakpoints</span></span>
      <span class="pane-sub">Ctrl+Enter to run</span>
    </div>
    <div id="editor"></div>
  </div>
  <div class="pane">
    <div class="pane-head">
      <span>Tests <span class="pane-sub">tests.abu</span></span>
      <button type="button" class="subtle" id="add-test">+ New Test</button>
    </div>
    <div id="test-editor"></div>
  </div>
</div>
<div class="toolbar">
  <button id=run class="primary">Run</button>
  <button id=run-vm class="vm-btn" type="button" title="Run on Abuya Bytecode VM">Run VM</button>
  <button id=run-wasm class="wasm-btn" type="button" title="Compile and execute WebAssembly target">WASM (Browser)</button>
  <select id=browser-target aria-label="Compile target" style="border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;font-size:13px;background:#fff;color:#0f172a">
    <option value="wat">Target: WAT</option>
    <option value="ssa">Target: SSA / MIR</option>
    <option value="ssa-svg">Target: SSA CFG Visualizer</option>
    <option value="ssa-dot">Target: Graphviz DOT</option>
    <option value="ast-svg">Target: AST Tree (SVG)</option>
    <option value="ast-json">Target: AST Tree (JSON)</option>
    <option value="c">Target: C99 / .abyc</option>
    <option value="llvm">Target: LLVM IR</option>
  </select>
  <button id=compile-browser class="subtle" type="button" title="Inspect compiled IR or disassembly">Inspect IR</button>
  <button id=ssa-visualizer-btn class="nyis-btn" type="button" title="View Control-Flow Graph with Phi nodes and Dominance Frontiers">SSA CFG</button>
  <button id=ast-visualizer-btn class="nyis-btn" type="button" title="View Abstract Syntax Tree and download JSON or SVG">AST Tree</button>
  <button id=fmt-btn class="subtle" type="button" title="Format .aby source via authoritative compiler formatter">Format .aby</button>
  <button id=run-gpu class="wasm-btn" type="button" title="Probe WebGPU hardware adapter and run WGSL compute kernel">GPU (WebGPU)</button>
  <button id=debug-start class="dbg-btn" type="button">Debug</button>
  <button id=nyis-btn class="nyis-btn" type="button" title="Nyis: Picha mar lokruok mar gik gi D3.js">Nyis (D3)</button>
  <button id=ndik-btn class="ndik-btn" type="button" title="Ndik: Nono chike mag Dholuo">Ndik</button>
  <button id=phase1-btn class="subtle" type="button" title="Phase 1 Morphological & Ownership Analyzer (MorphologicalToken, ^, &, &!, !{...})">Phase 1 Check</button>
  <button id=run-tests class="test-btn">Run Tests</button>
  <span class="hint" id="hint"></span>
</div>
<div id="phase1-panel" class="ndik-panel" aria-live="polite"></div>
<section id="nyis-panel" class="nyis-panel" aria-label="Nyis Picha mar Lokruok">
  <div class="nyis-head">
    <div class="nyis-title-wrap">
      <h2>NYIS — Picha mar Lokruok mar Nengo (D3.js)</h2>
      <div class="nyis-sub">Pimo lokruok mar gik moseket e okang&#39; ka okang&#39; mar tich</div>
    </div>
    <div class="nyis-controls">
      <label class="nyis-kuom-label" for="nyis-kuom">Kuom (Rangi):</label>
      <select id="nyis-kuom" aria-label="Kuom mar Rangi">
        <option value="lolwe">Nam Lolwe (Pi gi Toho)</option>
        <option value="lowo">Lowo gi Lwanda (Chilo gi Kidi)</option>
        <option value="chieng">Chieng&#39; gi Koth (Polo gi Mor)</option>
        <option value="lum">Lum gi Yath (Bungu gi Aluru)</option>
      </select>
      <div id="nyis-swatches" class="nyis-swatches" aria-hidden="true"></div>
      <button type="button" class="subtle" id="nyis-refresh">Los Kendo</button>
      <button type="button" class="subtle" id="nyis-close">Lor</button>
    </div>
  </div>
  <div id="nyis-summary" class="nyis-summary"></div>
  <div id="nyis-vars-bar" class="nyis-vars-bar"></div>
  <div class="nyis-body">
    <div class="nyis-chart-block">
      <h3>Lokruok mar Namba e Okang&#39; ka Okang&#39;</h3>
      <div id="nyis-line-wrap" class="nyis-svg-wrap"></div>
    </div>
    <div class="nyis-chart-block">
      <h3>Ranyisi mar Lokruok Duto (Gik ma Olokore)</h3>
      <div id="nyis-matrix-wrap" class="nyis-svg-wrap"></div>
    </div>
  </div>
</section>
<div id="nyis-tooltip" class="nyis-tooltip"></div>
<div id="ndik-panel" class="ndik-panel" aria-live="polite"></div>
<section id="dbg-panel" class="dbg-panel" aria-label="Abuya Visual Debugger">
  <div id="dbg-bar" class="dbg-bar">
    <div class="dbg-actions">
      <button type="button" id="dbg-continue" title="Continue to next breakpoint or end">Continue</button>
      <button type="button" id="dbg-over" title="Step Over current line">Step Over</button>
      <button type="button" id="dbg-into" title="Step Into function calls">Step Into</button>
      <button type="button" id="dbg-out-btn" title="Step Out of current function">Step Out</button>
      <button type="button" id="dbg-back" title="Step Back one execution step">Step Back</button>
      <button type="button" id="dbg-restart" title="Restart debug trace">Restart</button>
      <button type="button" id="dbg-stop" class="dbg-stop" title="Exit debugger">Stop</button>
    </div>
    <div id="dbg-status" class="dbg-status"></div>
  </div>
  <div class="dbg-scrubber-row">
    <span id="dbg-step-counter">Step 0 / 0</span>
    <input type="range" id="dbg-scrubber" min="0" max="0" value="0" aria-label="Timeline step scrubber">
    <span id="dbg-stmt-label"></span>
  </div>
  <div class="dbg-grid">
    <div class="dbg-col">
      <h3 class="dbg-sec-title">Variables &amp; Scopes</h3>
      <div id="dbg-scopes"></div>
    </div>
    <div class="dbg-col">
      <h3 class="dbg-sec-title">Call Stack</h3>
      <ul id="dbg-stack" class="dbg-stack-list"></ul>
      <h3 class="dbg-sec-title">Breakpoints</h3>
      <ul id="dbg-bps" class="dbg-bp-list"></ul>
      <h3 class="dbg-sec-title">Output at Step</h3>
      <div id="dbg-stdout" class="dbg-out-box"></div>
      <div id="dbg-err" class="dbg-err-box" style="display:none"></div>
    </div>
  </div>
</section>
<div id="test-results" class="results" aria-live="polite"></div>
<pre id=out></pre>

<section id="docs-panel" class="docs" aria-label="Abuya Dholuo Documentation Viewer">
  <div class="docs-head">
    <div>
      <h2 class="docs-title">Abuya Dholuo Reference Guide</h2>
      <div class="docs-counts" id="docs-counts"></div>
      <p class="docs-disclaimer" id="docs-disclaimer"></p>
    </div>
  </div>
  <div class="docs-body" id="docs-body">
    <div class="docs-tabs" role="tablist" aria-label="Reference sections">
      <button type="button" class="docs-tab active" data-tab="syntax" role="tab" aria-selected="true">Syntax Guide</button>
      <button type="button" class="docs-tab" data-tab="phase1" role="tab" aria-selected="false">Phase 1 Spec</button>
      <button type="button" class="docs-tab" data-tab="vocab" role="tab" aria-selected="false">Dholuo Vocabulary</button>
      <button type="button" class="docs-tab" data-tab="builtins" role="tab" aria-selected="false">Built-in Functions</button>
      <button type="button" class="docs-tab" data-tab="stdlib" role="tab" aria-selected="false">Standard Library</button>
    </div>
    <div id="docs-controls" class="docs-filters" style="display:none">
      <input type="search" id="docs-search" class="docs-search" placeholder="Search Dholuo term, programming concept, or stdlib module..." aria-label="Search documentation">
      <div class="filter-seg" id="docs-cat-filters"></div>
    </div>
    <div id="docs-content"></div>
  </div>
</section>

<script src="/vendor/d3/d3.min.js"></script>
<script src="/vendor/monaco/vs/loader.js"></script>
<script src="/public/monaco-abuya.js"></script>
<script src="/public/browser-compiler.js"></script>
<script>
const EX_BUNDLE=__EXAMPLES__;
const DOCS_DATA=__DOCS_DATA__;
const EX=EX_BUNDLE.main||{};
const EX_TESTS=EX_BUNDLE.tests||{};
const DEFAULT_TESTS=__DEFAULT_TESTS__;
const LESSON={
  en:"Edit main.abu or write automated tests in tests.abu using tich test_*(): (or pim_*:) and @test assertions.",
  luo:"Ndik main.abu kata los pim e tests.abu gi tich pim_*(): gi @test. Ti gi Nyis (D3) mondo ine lokruok mar nengo, kata Ndik mondo inon chike mag Dholuo."
};
const HINT={
  en:"Snippets: tich, tich-kit, ka-to, kinde, kendo, kuom, pimo, pim (Ctrl+Space)",
  luo:"Weche machuok: tich, tich-kit, ka-to, kinde, kendo, kuom, pimo, pim (Ctrl+Space)"
};
const ex=document.getElementById('ex'),lang=document.getElementById('lang'),lesson=document.getElementById('lesson'),hint=document.getElementById('hint');
const outEl=document.getElementById('out'),resultsEl=document.getElementById('test-results');
for(const k of Object.keys(EX)){const o=document.createElement('option');o.textContent=k;ex.appendChild(o)}
function tr(){lesson.textContent=LESSON[lang.value];hint.textContent=HINT[lang.value]}
lang.onchange=tr;tr();

let editor=null,testEditor=null,activeEditorKind='main';
let pendingCode=EX[ex.value]||'';
let pendingTests=EX_TESTS[ex.value]||DEFAULT_TESTS;

function clearMarkers(ed){
  if(ed&&window.monaco){
    const model=ed.getModel();
    if(model)monaco.editor.setModelMarkers(model,'abuya',[]);
  }
}
function applyMarkers(ed,diags){
  if(!ed||!window.monaco)return;
  const model=ed.getModel();
  if(!model)return;
  const lineCount=model.getLineCount();
  const markers=(Array.isArray(diags)?diags:[]).map(d=>{
    const line=Math.min(Math.max(1,Number(d.line)||1),lineCount);
    const col=Math.max(1,Number(d.col)||1);
    const endCol=Math.max(col+1,model.getLineMaxColumn(line));
    const parts=[d.message||'Error'];
    if(Array.isArray(d.stack)&&d.stack.length>0){
      parts.push('Stack: '+d.stack.map(f=>'tich '+f.name+' (line '+f.line+')').join(' -> '));
    }
    if(d.hint)parts.push('Hint: '+d.hint);
    return{
      startLineNumber:line,
      startColumn:col,
      endLineNumber:line,
      endColumn:endCol,
      message:parts.join('\\n'),
      severity:d.severity==='warning'?monaco.MarkerSeverity.Warning:monaco.MarkerSeverity.Error,
      source:'abuya'+(d.kind?' ('+d.kind+')':'')
    };
  });
  monaco.editor.setModelMarkers(model,'abuya',markers);
}
function getCode(){return editor?editor.getValue():pendingCode}
function getTests(){return testEditor?testEditor.getValue():pendingTests}
function setCode(val){pendingCode=val;if(editor){editor.setValue(val);clearMarkers(editor);}}
function setTests(val){pendingTests=val;if(testEditor){testEditor.setValue(val);clearMarkers(testEditor);}}
function focusLocation(source,line,col){
  const target=source==='main'?editor:testEditor;
  if(!target)return;
  const ln=Math.max(1,Number(line)||1);
  const cl=Math.max(1,Number(col)||1);
  target.revealLineInCenter(ln);
  target.setPosition({lineNumber:ln,column:cl});
  target.focus();
}
function insertSnippetIntoEditor(text,targetKind){
  const kind=targetKind||activeEditorKind||'main';
  const ed=kind==='tests'?testEditor:editor;
  if(!ed){
    if(kind==='tests')setTests((getTests()?getTests().replace(/\\s+$/,'')+'\\n\\n':'')+text);
    else setCode((getCode()?getCode().replace(/\\s+$/,'')+'\\n\\n':'')+text);
    return;
  }
  const sel=ed.getSelection();
  ed.executeEdits('abuya-docs',[{range:sel,text:text,forceMoveMarkers:true}]);
  ed.focus();
}

const mainFileLabel=document.getElementById('main-file-label');
function isAbyProgram(){
  if(ex.value&&ex.value.endsWith('.aby'))return true;
  const code=getCode();
  return /\\btich\\s+[A-Za-z_][\\w]*\\s*\\([^)]*\\)[^{]*\\{|\\!\\{(?:ler|lok|nyis|neno|sim|mbui|kanyo|rieko|yath|sawa|piny|keth|pure|mut|io|net|sys|clock|unsafe)|^\\s*\\/\\//m.test(code);
}
function updateMainFileLabel(){
  if(!mainFileLabel)return;
  const name=ex.value||(isAbyProgram()?'main.aby':'main.abu');
  mainFileLabel.textContent=name+' · click gutter for breakpoints';
}
updateMainFileLabel();

ex.onchange=()=>{
  stopDebugger();
  nyisPanel.className='nyis-panel';
  ndikPanel.className='ndik-panel';
  hideNyisTip();
  breakpoints.clear();
  refreshDebugDecorations();
  setCode(EX[ex.value]||'');
  setTests(EX_TESTS[ex.value]||DEFAULT_TESTS);
  updateMainFileLabel();
  outEl.textContent='';
  resultsEl.className='results';
  resultsEl.replaceChildren();
};

document.getElementById('add-test').onclick=()=>{
  const cur=getTests();
  const hasImport=/\\bkel\\s+"@test"/.test(cur);
  const idx=(cur.match(/\\btich\\s+(?:test_|pim_)/g)||[]).length+1;
  const stub=(cur.trim()&&!hasImport?'kel "@test" kaka test\\n\\n':'')+(cur.trim()?cur.replace(/\\s+$/,'')+'\\n\\n':'kel "@test" kaka test\\n\\n')+'tich test_case_'+idx+'():\\n    test.assert_eq(1, 1)\\n';
  setTests(stub);
  if(testEditor){
    const model=testEditor.getModel();
    if(model)focusLocation('tests',model.getLineCount()-1,5);
  }
};

function renderTestResults(res){
  resultsEl.replaceChildren();
  resultsEl.className='results visible';

  const head=document.createElement('div');
  const statusClass=res.total===0&&res.code===0?'empty':(res.failed>0||res.code!==0?'fail':'pass');
  head.className='results-head '+statusClass;

  const summary=document.createElement('span');
  if(res.total===0&&res.code===0){
    summary.textContent='No tests discovered — define tich test_name(): or call test.assert_eq(...) in tests.abu';
  }else if(res.total===0){
    summary.textContent='Test run aborted due to compile/setup error';
  }else{
    summary.textContent=res.passed+' passed, '+res.failed+' failed ('+res.total+' total)';
  }
  const dur=document.createElement('span');
  dur.textContent=(res.durationMs||0)+' ms';
  head.appendChild(summary);
  head.appendChild(dur);
  resultsEl.appendChild(head);

  if(Array.isArray(res.results)&&res.results.length>0){
    const ul=document.createElement('ul');
    ul.className='test-list';
    for(const item of res.results){
      const li=document.createElement('li');
      li.className='test-item'+(item.line?' clickable':'');
      if(item.line){
        li.onclick=()=>focusLocation(item.source||'tests',item.line,item.col||1);
      }
      const row=document.createElement('div');
      row.className='test-row';

      const left=document.createElement('div');
      left.className='test-left';
      const status=document.createElement('span');
      status.className='test-status '+(item.status==='passed'?'pass':'fail');
      status.textContent=item.status==='passed'?'PASS':'FAIL';
      const name=document.createElement('span');
      name.className='test-name';
      name.textContent=item.name;
      left.appendChild(status);
      left.appendChild(name);

      const meta=document.createElement('span');
      meta.className='test-meta';
      const srcLabel=item.source==='main'?'main.abu':'tests.abu';
      meta.textContent=srcLabel+(item.line?':'+item.line:'')+' · '+item.assertions+' assert(s) · '+item.durationMs+' ms';

      row.appendChild(left);
      row.appendChild(meta);
      li.appendChild(row);

      if(item.status==='failed'){
        const detail=document.createElement('div');
        detail.className='test-detail';
        detail.textContent=item.message||'Test failed';
        if(item.expected!==undefined||item.actual!==undefined){
          const diff=document.createElement('div');
          diff.className='test-diff';
          diff.textContent='Expected: '+(item.expected??'')+'\\nActual:   '+(item.actual??'');
          detail.appendChild(diff);
        }
        if(Array.isArray(item.stack)&&item.stack.length>0){
          const stk=document.createElement('div');
          stk.className='test-diff';
          stk.textContent='Stack: '+item.stack.map(f=>'tich '+f.name+' (line '+f.line+')').join(' -> ');
          detail.appendChild(stk);
        }
        if(item.hint){
          const h=document.createElement('div');
          h.className='test-hint';
          h.textContent='Hint: '+item.hint;
          detail.appendChild(h);
        }
        li.appendChild(detail);
      }

      if(item.stdout){
        const sout=document.createElement('div');
        sout.className='test-out';
        sout.textContent=item.stdout;
        li.appendChild(sout);
      }

      ul.appendChild(li);
    }
    resultsEl.appendChild(ul);
  }
}

function mapAbyDiagnostics(res){
  const list=[
    ...(Array.isArray(res.lexErrors)?res.lexErrors:[]),
    ...(Array.isArray(res.parseErrors)?res.parseErrors:[]),
    ...(Array.isArray(res.semanticDiagnostics)?res.semanticDiagnostics:[])
  ];
  return list.map(d=>({
    kind:'aby',
    severity:d.level==='warning'?'warning':'error',
    message:'['+(d.code||'ABY')+'] '+d.message,
    hint:d.hint,
    line:d.span?d.span.line:1,
    col:d.span?d.span.col:1
  }));
}

async function runCode(engine){
  stopDebugger();
  clearMarkers(testEditor);
  resultsEl.className='results';
  resultsEl.replaceChildren();
  updateMainFileLabel();
  if(isAbyProgram()){
    const r=await fetch('/api/abuya/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode(),target:'all'})});
    const j=await r.json();
    const diags=mapAbyDiagnostics(j);
    applyMarkers(editor,diags);
    if(!j.ok){
      const lines=diags.map(d=>'line '+d.line+':'+d.col+' '+d.message+(d.hint?' ('+d.hint+')':''));
      if(j.execution&&j.execution.error)lines.push(j.execution.error);
      outEl.textContent=lines.join('\\n')||'ABUYA compilation failed.';
      return;
    }
    const stdout=j.execution&&Array.isArray(j.execution.stdout)?j.execution.stdout.join('\\n'):'';
    const mem=j.execution&&j.execution.memory?j.execution.memory:{liveHandles:0,totalDropped:0};
    const opt=j.optimizationStats||{foldedConstants:0,removedDeadInstructions:0};
    const dceCount=opt.removedDeadInstructions??opt.deadInstsRemoved??0;
    outEl.textContent='[ABUYA Register VM | .abyc '+j.abycBytesLength+' bytes | MIR folded='+(opt.foldedConstants||0)+' dce='+dceCount+' | dropped='+mem.totalDropped+' live='+mem.liveHandles+']\\n'+(stdout?stdout+'\\n':'');
    return;
  }
  const r=await fetch('/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode(),lang:lang.value,engine:engine||'interp'})});
  const j=await r.json();
  outEl.textContent=(j.stdout||'')+(j.stderr||'')+(j.error||'');
  applyMarkers(editor,j.diagnostics);
}

async function runWasmInBrowser(){
  stopDebugger();
  clearMarkers(testEditor);
  resultsEl.className='results';
  resultsEl.replaceChildren();
  const code=getCode();
  if(isAbyProgram()){
    const r=await fetch('/api/abuya/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,target:'wasm'})});
    const j=await r.json();
    const diags=mapAbyDiagnostics(j);
    applyMarkers(editor,diags);
    if(!j.ok||!j.wasmBytesBase64){
      outEl.textContent=diags.map(d=>'line '+d.line+':'+d.col+' '+d.message).join('\\n')||'ABUYA WASM compilation failed';
      return;
    }
    const raw=atob(j.wasmBytesBase64);
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    try{
      const mod=await WebAssembly.compile(bytes);
      const exportsList=WebAssembly.Module.exports(mod).map(e=>e.name+'('+e.kind+')');
      const stdout=j.execution&&Array.isArray(j.execution.stdout)?j.execution.stdout.join('\\n'):'';
      outEl.textContent='[ABUYA MIR -> WebAssembly '+bytes.length+' bytes | exports: '+exportsList.join(', ')+']\\n'+(stdout?stdout+'\\n':'')+'\\n'+(j.wasmWat||'');
    }catch(ex){
      outEl.textContent='WASM verification error: '+(ex&&ex.message?ex.message:String(ex));
    }
    return;
  }
  if(window.AbuyaBrowserCompiler){
    if(DOCS_DATA&&Array.isArray(DOCS_DATA.entries))window.AbuyaBrowserCompiler.setVocabulary(DOCS_DATA.entries);
    const comp=window.AbuyaBrowserCompiler.compile(code,{target:'wasm'});
    applyMarkers(editor,comp.diagnostics);
    if(!comp.ok||!comp.bytes){
      outEl.textContent=(comp.stderr||'')+(comp.error||'In-browser WASM compilation failed');
      return;
    }
    try{
      const res=await window.AbuyaBrowserCompiler.runWasmBytes(comp.bytes);
      const warnText=(comp.warnings&&comp.warnings.length)?('[siem wasm] '+comp.warnings.join('; ')+'\\n'):'';
      outEl.textContent='[In-Browser WebAssembly '+comp.bytes.length+' bytes | SSA: '+comp.ssa.stats.blocks+' blocks, '+comp.ssa.stats.phis+' phi]\\n'+warnText+(res.stdout||'');
    }catch(ex){
      outEl.textContent='WASM runtime error: '+(ex&&ex.message?ex.message:String(ex));
    }
    return;
  }
  const r=await fetch('/compile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,target:'wasm',lang:lang.value})});
  const j=await r.json();
  applyMarkers(editor,j.diagnostics);
  if(!j.ok||!j.wasmBase64){
    outEl.textContent=(j.stderr||'')+(j.error||'Compilation failed');
    return;
  }
  const raw=atob(j.wasmBase64);
  const bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  const lines=[];
  let cur='';
  let mem=null;
  const dec=new TextDecoder('utf-8');
  try{
    const res=await WebAssembly.instantiate(bytes,{
      env:{
        print_i64:(v)=>{cur+=String(v);},
        print_f64:(v)=>{cur+=Number.isInteger(v)?(v+'.0'):String(v);},
        print_bool:(v)=>{cur+=v?'adier':'miriambo';},
        print_str:(ptr,len)=>{if(mem)cur+=dec.decode(new Uint8Array(mem.buffer,ptr,len));},
        print_space:()=>{cur+=' ';},
        print_nl:()=>{lines.push(cur);cur='';}
      }
    });
    mem=res.instance.exports.memory||null;
    if(typeof res.instance.exports.main==='function')res.instance.exports.main();
    if(cur.length>0)lines.push(cur);
    const warnText=(j.warnings&&j.warnings.length)?('[siem wasm] '+j.warnings.join('; ')+'\\n'):'';
    outEl.textContent='[WebAssembly '+bytes.length+' bytes]\\n'+warnText+lines.join('\\n')+(lines.length?'\\n':'');
  }catch(ex){
    outEl.textContent='WASM runtime error: '+(ex&&ex.message?ex.message:String(ex));
  }
}

async function runBrowserCompileInspect(){
  stopDebugger();
  clearMarkers(testEditor);
  resultsEl.className='results';
  resultsEl.replaceChildren();
  const sel=document.getElementById('browser-target');
  const mode=sel?sel.value:'ssa';
  if(mode==='ast-svg'||mode==='ast-json'){
    const r=await fetch('/api/abuya/ast',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode(),mode:'auto',title:'ABUYA Abstract Syntax Tree'})});
    const j=await r.json();
    const diags=mapAbyDiagnostics(j);
    applyMarkers(editor,diags);
    if(!j.ok||!j.tree){
      outEl.textContent=j.error||'AST generation failed';
      return;
    }
    const wrap=document.createElement('div');
    wrap.style.cssText='padding:10px;background:#020617;border-radius:8px;display:flex;flex-direction:column;gap:10px;';
    const bar=document.createElement('div');
    bar.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;';
    const mkDl=(content,mime,filename,label)=>{
      const a=document.createElement('a');
      const blob=new Blob([content],{type:mime});
      a.href=URL.createObjectURL(blob);
      a.download=filename;
      a.textContent=label;
      a.style.cssText='display:inline-block;padding:5px 10px;background:#0f766e;color:#fff;border-radius:6px;text-decoration:none;font-size:12px;font-weight:600;';
      return a;
    };
    if(j.json)bar.appendChild(mkDl(j.json,'application/json;charset=utf-8','abuya-ast.json','Download AST JSON'));
    if(j.svg)bar.appendChild(mkDl(j.svg,'image/svg+xml;charset=utf-8','abuya-ast.svg','Download AST SVG'));
    wrap.appendChild(bar);
    if(mode==='ast-svg'&&j.svg){
      const svgHost=document.createElement('div');
      svgHost.style.overflow='auto';
      svgHost.innerHTML=j.svg;
      wrap.appendChild(svgHost);
      outEl.textContent=j.ascii||'AST SVG rendered.';
    }else{
      outEl.textContent=j.json||'';
    }
    resultsEl.className='results visible';
    resultsEl.replaceChildren(wrap);
    return;
  }
  if(isAbyProgram()){
    const r=await fetch('/api/abuya/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode(),target:'all'})});
    const j=await r.json();
    const diags=mapAbyDiagnostics(j);
    applyMarkers(editor,diags);
    if(!j.ok){
      outEl.textContent=diags.map(d=>'line '+d.line+':'+d.col+' '+d.message).join('\\n')||'ABUYA compilation failed';
      return;
    }
    if(mode==='wat')outEl.textContent=j.wasmWat||'';
    else if(mode==='ssa')outEl.textContent=j.ssaText||j.mirText||'';
    else if(mode==='ssa-svg'){
      if(j.ssaSvg){
        resultsEl.className='results';
        resultsEl.innerHTML='<div style="overflow:auto;padding:12px;background:#020617;border-radius:8px;">'+j.ssaSvg+'</div>';
        outEl.textContent='SSA CFG SVG rendered successfully.';
      } else {
        outEl.textContent='No SSA SVG generated.';
      }
    }
    else if(mode==='ssa-dot'){
      const dotText=j.ssaDot||'';
      outEl.textContent=dotText;
      if(dotText){
        const blob=new Blob([dotText+'\\n'],{type:'text/vnd.graphviz;charset=utf-8'});
        const url=URL.createObjectURL(blob);
        const dl=document.createElement('a');
        dl.href=url;
        dl.download='abuya_ssa.dot';
        dl.textContent='Download abuya_ssa.dot';
        dl.style.cssText='display:inline-block;padding:6px 12px;background:#0f766e;color:#fff;border-radius:6px;text-decoration:none;font-size:13px;font-weight:600;';
        const wrap=document.createElement('div');
        wrap.style.padding='8px';
        wrap.appendChild(dl);
        resultsEl.className='results visible';
        resultsEl.replaceChildren(wrap);
      }
    }
    else if(mode==='c')outEl.textContent=j.disassembly||'';
    else if(mode==='llvm')outEl.textContent=j.llvmIr||'';
    return;
  }
  if(!window.AbuyaBrowserCompiler){
    outEl.textContent='Browser compiler script not loaded.';
    return;
  }
  if(DOCS_DATA&&Array.isArray(DOCS_DATA.entries))window.AbuyaBrowserCompiler.setVocabulary(DOCS_DATA.entries);
  const target=mode==='wat'?'wasm':(mode==='ssa-svg'||mode==='ssa-dot'?'ssa':mode);
  const comp=window.AbuyaBrowserCompiler.compile(getCode(),{target});
  applyMarkers(editor,comp.diagnostics);
  if(!comp.ok){
    outEl.textContent=(comp.stderr||'')+(comp.error||'In-browser compilation failed');
    return;
  }
  const warns=(comp.warnings&&comp.warnings.length)?('[siem] '+comp.warnings.join('; ')+'\\n\\n'):'';
  const biCount=Array.isArray(comp.biTonal)?comp.biTonal.length:0;
  const header='[In-Browser Compiler -> '+mode.toUpperCase()+' | Bi-tonal symbols: '+biCount+']\\n';
  if(mode==='wat')outEl.textContent=header+warns+(comp.text||'');
  else if(mode==='ssa')outEl.textContent=header+warns+(comp.ssaText||'');
  else if(mode==='ssa-svg'){
    const blocks=(comp.ssa&&Array.isArray(comp.ssa.blocks))?comp.ssa.blocks:[];
    const rowH=78,boxW=420,pad=24;
    const svgH=Math.max(140,pad*2+blocks.length*(rowH+22));
    const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const nodesSvg=blocks.map((b,idx)=>{
      const y=pad+idx*(rowH+22);
      const label=esc(b.label||('bb'+idx));
      const instrs=esc((b.instrs||[]).slice(0,2).join(' | ')||'ret');
      const arrow=idx<blocks.length-1?'<line x1="'+(pad+boxW/2)+'" y1="'+(y+rowH)+'" x2="'+(pad+boxW/2)+'" y2="'+(y+rowH+22)+'" stroke="#38bdf8" stroke-width="2" />':'';
      return '<rect x="'+pad+'" y="'+y+'" width="'+boxW+'" height="'+rowH+'" rx="8" fill="#0f172a" stroke="#2dd4bf" stroke-width="1.5"/>'+
        '<text x="'+(pad+12)+'" y="'+(y+22)+'" fill="#2dd4bf" font-family="monospace" font-size="12" font-weight="700">'+label+'</text>'+
        '<text x="'+(pad+12)+'" y="'+(y+46)+'" fill="#cbd5e1" font-family="monospace" font-size="11">'+instrs.slice(0,56)+'</text>'+arrow;
    }).join('');
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(boxW+pad*2)+'" height="'+svgH+'" viewBox="0 0 '+(boxW+pad*2)+' '+svgH+'">'+nodesSvg+'</svg>';
    resultsEl.className='results visible';
    resultsEl.innerHTML='<div style="overflow:auto;padding:12px;background:#020617;border-radius:8px;">'+svg+'</div>';
    outEl.textContent=header+warns+(comp.ssaText||'SSA CFG rendered successfully.');
  }
  else if(mode==='ssa-dot'){
    const blocks=(comp.ssa&&Array.isArray(comp.ssa.blocks))?comp.ssa.blocks:[];
    const dotLines=['digraph AbuyaSSA {','  node [shape=box,fontname="monospace"];'];
    blocks.forEach((b,idx)=>{
      dotLines.push('  bb'+idx+' [label="'+(b.label||('bb'+idx))+'"];');
      if(idx<blocks.length-1)dotLines.push('  bb'+idx+' -> bb'+(idx+1)+';');
    });
    dotLines.push('}');
    outEl.textContent=dotLines.join('\\n');
  }
  else if(mode==='c')outEl.textContent=header+warns+(comp.code||'');
  else if(mode==='llvm')outEl.textContent=header+warns+(comp.ir||'');
}

async function formatAbySource(){
  const r=await fetch('/api/abuya/format',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode()})});
  const j=await r.json();
  if(typeof j.formatted==='string'){
    setCode(j.formatted);
    outEl.textContent='Formatted via ABUYA compiler formatter.';
  }
}

const ndikPanel=document.getElementById('ndik-panel');
async function runNdik(){
  const r=await fetch('/ndik',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode()})});
  const j=await r.json();
  applyMarkers(editor,j.diagnostics);
  ndikPanel.replaceChildren();
  ndikPanel.className='ndik-panel visible';
  const head=document.createElement('div');
  const cls=j.errors>0?'fail':(j.warnings>0?'warn':'pass');
  head.className='ndik-head '+cls;
  const title=document.createElement('span');
  title.textContent=j.findings.length===0
    ?'NDIK: Ber! Onge ketho kata siem mar Dholuo.'
    :('NDIK: Ketho '+j.errors+', Siem '+j.warnings);
  const closeBtn=document.createElement('button');
  closeBtn.type='button';
  closeBtn.className='subtle';
  closeBtn.textContent='Lor';
  closeBtn.onclick=()=>{ndikPanel.className='ndik-panel';};
  head.appendChild(title);
  head.appendChild(closeBtn);
  ndikPanel.appendChild(head);
  if(Array.isArray(j.findings)&&j.findings.length>0){
    const ul=document.createElement('ul');
    ul.className='ndik-list';
    for(const f of j.findings){
      const li=document.createElement('li');
      li.className='ndik-item';
      li.onclick=()=>focusLocation('main',f.line,f.col||1);
      const top=document.createElement('div');
      const meta=document.createElement('span');
      meta.className='ndik-meta';
      meta.textContent='['+f.severity.toUpperCase()+' '+f.code+' · layn '+f.line+':'+f.col+']';
      const msg=document.createElement('span');
      msg.textContent=f.message;
      top.appendChild(meta);
      top.appendChild(msg);
      const sug=document.createElement('div');
      sug.className='ndik-sug';
      sug.textContent='Paro: '+f.suggestion;
      li.appendChild(top);
      li.appendChild(sug);
      ul.appendChild(li);
    }
    ndikPanel.appendChild(ul);
  }
}

const phase1Panel=document.getElementById('phase1-panel');
const PHASE1_SAMPLE=[
  'kido Duoko<T, E> = Yie(T) | Ketho(E);',
  '',
  'tich process(&input: Wach) -> Duoko<Namba64, Wach> !{ler} {',
  '    chwech ^res: Duoko<Namba64, Wach> = Yie(42);',
  '    dwoko ^res;',
  '}',
  '',
  'chwech ^data: KanoGik<Namba64> = [10, 20, 30];',
  'chwech view = &data;',
  'chwech ^outcome: Duoko<Namba64, Wach> = Yie(100);',
  'nyiso outcome {',
  '    Yie(v) => v,',
  '    Ketho(e) => 0,',
  '}'
].join('\\n');

async function runPhase1Check(){
  const r=await fetch('/api/phase1/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode()})});
  const j=await r.json();
  const diags=(Array.isArray(j.diagnostics)?j.diagnostics:[]).map(d=>({
    kind:'phase1',
    severity:d.level==='warning'?'warning':'error',
    message:'['+d.code+'] '+d.message,
    hint:d.hint,
    line:d.span?d.span.line:1,
    col:d.span?d.span.col:1
  }));
  applyMarkers(editor,diags);
  phase1Panel.replaceChildren();
  phase1Panel.className='ndik-panel visible';
  const head=document.createElement('div');
  head.className='ndik-head '+(j.ok?'pass':'fail');
  const title=document.createElement('span');
  const s=j.summary||{};
  const own=s.ownershipMarkers||{owned:0,sharedBorrow:0,exclusiveBorrow:0};
  title.textContent='PHASE 1 (v'+(j.specVersion||'0.1.0')+') · '+(j.ok?'Valid':'Errors: '+diags.length)+
    ' · Tokens: '+(s.tokenCount||0)+
    ' · ^:'+own.owned+' &:'+own.sharedBorrow+' &!:'+own.exclusiveBorrow+
    ' · Effects: '+((s.effectAnnotations&&s.effectAnnotations.length)?s.effectAnnotations.join(','):'none');
  const btns=document.createElement('div');
  btns.style.display='flex';
  btns.style.gap='.4rem';
  const sampleBtn=document.createElement('button');
  sampleBtn.type='button';
  sampleBtn.className='subtle';
  sampleBtn.textContent='Load Phase 1 Sample';
  sampleBtn.onclick=()=>{setCode(PHASE1_SAMPLE);runPhase1Check();};
  const closeBtn=document.createElement('button');
  closeBtn.type='button';
  closeBtn.className='subtle';
  closeBtn.textContent='Close';
  closeBtn.onclick=()=>{phase1Panel.className='ndik-panel';};
  btns.appendChild(sampleBtn);
  btns.appendChild(closeBtn);
  head.appendChild(title);
  head.appendChild(btns);
  phase1Panel.appendChild(head);

  if(diags.length>0){
    const ul=document.createElement('ul');
    ul.className='ndik-list';
    for(const d of j.diagnostics){
      const li=document.createElement('li');
      li.className='ndik-item';
      li.onclick=()=>focusLocation('main',d.span?d.span.line:1,d.span?d.span.col:1);
      const meta=document.createElement('span');
      meta.className='ndik-meta';
      meta.textContent='['+d.code+' · line '+(d.span?d.span.line:1)+':'+(d.span?d.span.col:1)+' byte '+((d.span&&d.span.byte_start)||0)+'..'+(d.span?d.span.byte_end:0)+']';
      const msg=document.createElement('span');
      msg.textContent=d.message;
      li.appendChild(meta);
      li.appendChild(msg);
      if(d.hint){
        const sug=document.createElement('div');
        sug.className='ndik-sug';
        sug.textContent='Hint: '+d.hint;
        li.appendChild(sug);
      }
      ul.appendChild(li);
    }
    phase1Panel.appendChild(ul);
  }
  const tokPreview=document.createElement('pre');
  tokPreview.className='syntax-code';
  tokPreview.style.margin='0';
  tokPreview.style.border='none';
  tokPreview.style.maxHeight='12rem';
  tokPreview.style.overflow='auto';
  const sampleToks=(j.tokens||[]).slice(0,24).map(t=>
    t.lexeme+' -> '+t.canonical_keyword+
    (t.ownership_marker?' ['+t.ownership_marker+']':'')+
    (t.effect_marker?' [!{'+t.effect_marker.join(',')+'}]':'')+
    (t.atr_class?' [ATR:'+t.atr_class+']':'')+
    (t.tone_metadata?' [Tone:'+t.tone_metadata+']':'')+
    ' @b'+t.source_span.byte_start+'..'+t.source_span.byte_end
  );
  tokPreview.textContent=sampleToks.length?sampleToks.join('\\n'):'No tokens.';
  phase1Panel.appendChild(tokPreview);
}
document.getElementById('phase1-btn').onclick=runPhase1Check;

async function runTests(){
  stopDebugger();
  if(isAbyProgram()){
    const t0=performance.now();
    const r=await fetch('/api/abuya/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:getCode(),target:'vm'})});
    const j=await r.json();
    const diags=mapAbyDiagnostics(j);
    applyMarkers(editor,diags);
    const dur=Math.max(1,Math.round(performance.now()-t0));
    const stdout=j.execution&&Array.isArray(j.execution.stdout)?j.execution.stdout.join('\\n'):'';
    renderTestResults({
      ok:Boolean(j.ok),
      code:j.ok?0:1,
      passed:j.ok?1:0,
      failed:j.ok?0:1,
      total:1,
      durationMs:dur,
      results:[{
        name:(ex.value||'main.aby')+' :: __main__()',
        source:'main',
        status:j.ok?'passed':'failed',
        assertions:1,
        durationMs:dur,
        message:j.ok?'Executed cleanly on Register VM':(diags[0]?.message||j.execution?.error||'Execution failed'),
        stdout
      }]
    });
    outEl.textContent=stdout||(diags.map(d=>d.message).join('\\n'));
    return;
  }
  const r=await fetch('/test',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:getCode(),tests:getTests(),lang:lang.value})
  });
  const j=await r.json();
  const diags=Array.isArray(j.diagnostics)?j.diagnostics:[];
  applyMarkers(editor,diags.filter(d=>d.file!=='tests'));
  applyMarkers(testEditor,diags.filter(d=>d.file==='tests'));
  renderTestResults(j);
  const setupText=j.setupStdout?('[setup output]\\n'+j.setupStdout+'\\n'):'';
  outEl.textContent=setupText+(j.stderr||'')+(j.error||'');
}

async function runWebGpuBridge(){
  stopDebugger();
  clearMarkers(testEditor);
  resultsEl.className='results';
  resultsEl.replaceChildren();
  const wgsl=[
    '@group(0) @binding(0) var<storage, read> a: array<f32>;',
    '@group(0) @binding(1) var<storage, read> b: array<f32>;',
    '@group(0) @binding(2) var<storage, read_write> out: array<f32>;',
    '@compute @workgroup_size(4)',
    'fn main(@builtin(global_invocation_id) gid: vec3<u32>){',
    '  let i: u32 = gid.x;',
    '  if(i < arrayLength(&out)){ out[i] = a[i] * b[i] + 1.0; }',
    '}'
  ].join('\\n');
  if(!navigator.gpu){
    outEl.textContent='[GPU @gpu] WebGPU adapter not exposed in this browser context; @gpu programs run on the Abuya SIMD Float64Array compute backend.\\nClick Run or Run VM to execute @gpu / @linalg / @ml / @bio code.';
    return;
  }
  try{
    const adapter=await navigator.gpu.requestAdapter();
    if(!adapter){
      outEl.textContent='[GPU @gpu] No physical WebGPU adapter found; using Abuya SIMD Float64Array compute backend.';
      return;
    }
    const device=await adapter.requestDevice();
    const a=new Float32Array([2,4,6,8]);
    const b=new Float32Array([3,5,7,9]);
    const byteLen=a.byteLength;
    const mkBuf=(data,usage)=>{
      const buf=device.createBuffer({size:byteLen,usage,mappedAtCreation:true});
      new Float32Array(buf.getMappedRange()).set(data);
      buf.unmap();
      return buf;
    };
    const bufA=mkBuf(a,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
    const bufB=mkBuf(b,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
    const bufOut=device.createBuffer({size:byteLen,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
    const readBuf=device.createBuffer({size:byteLen,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    const mod=device.createShaderModule({code:wgsl});
    const pipe=device.createComputePipeline({layout:'auto',compute:{module:mod,entryPoint:'main'}});
    const bg=device.createBindGroup({
      layout:pipe.getBindGroupLayout(0),
      entries:[
        {binding:0,resource:{buffer:bufA}},
        {binding:1,resource:{buffer:bufB}},
        {binding:2,resource:{buffer:bufOut}}
      ]
    });
    const enc=device.createCommandEncoder();
    const pass=enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0,bg);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(bufOut,0,readBuf,0,byteLen);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const res=Array.from(new Float32Array(readBuf.getMappedRange()));
    readBuf.unmap();
    const info=adapter.info||{};
    outEl.textContent='[WebGPU Hardware Compute: '+(info.vendor||'GPU')+' '+(info.architecture||'WGSL')+']\\nWGSL kernel out[i] = a[i]*b[i]+1.0 => ['+res.join(', ')+']';
  }catch(ex){
    outEl.textContent='WebGPU error: '+(ex&&ex.message?ex.message:String(ex));
  }
}

document.getElementById('run').onclick=()=>runCode('interp');
document.getElementById('run-vm').onclick=()=>runCode('vm');
document.getElementById('run-wasm').onclick=runWasmInBrowser;
document.getElementById('compile-browser').onclick=runBrowserCompileInspect;
document.getElementById('ssa-visualizer-btn').onclick=async()=>{
  const sel=document.getElementById('browser-target');
  if(sel) sel.value='ssa-svg';
  await runBrowserCompileInspect();
};
document.getElementById('ast-visualizer-btn').onclick=async()=>{
  const sel=document.getElementById('browser-target');
  if(sel) sel.value='ast-svg';
  await runBrowserCompileInspect();
};
document.getElementById('fmt-btn').onclick=formatAbySource;
document.getElementById('run-gpu').onclick=runWebGpuBridge;
document.getElementById('ndik-btn').onclick=runNdik;
document.getElementById('run-tests').onclick=runTests;

// Nyis (D3.js) Variable State Visualization & Kuom Traditional Dholuo Color Palettes
const nyisPanel=document.getElementById('nyis-panel');
const nyisKuomEl=document.getElementById('nyis-kuom');
const nyisSwatchesEl=document.getElementById('nyis-swatches');
const nyisSummaryEl=document.getElementById('nyis-summary');
const nyisVarsBarEl=document.getElementById('nyis-vars-bar');
const nyisLineWrap=document.getElementById('nyis-line-wrap');
const nyisMatrixWrap=document.getElementById('nyis-matrix-wrap');
const nyisTooltip=document.getElementById('nyis-tooltip');

const NYIS_KUOM_PALETTES={
  lolwe:{
    name:'Nam Lolwe',
    bg:'#f8fbfd',
    grid:'#dbeafe',
    axis:'#1e3a5f',
    heatBase:'#e0f2fe',
    heatChanged:'#0d9488',
    colors:['#0f4c81','#0d9488','#d97706','#e11d48','#0284c7','#7c3aed']
  },
  lowo:{
    name:'Lowo gi Lwanda',
    bg:'#fcfaf7',
    grid:'#ede5d8',
    axis:'#443627',
    heatBase:'#fef3c7',
    heatChanged:'#b45309',
    colors:['#b45309','#334155','#c2410c','#ca8a04','#0f766e','#6d28d9']
  },
  chieng:{
    name:"Chieng' gi Koth",
    bg:'#fcfbff',
    grid:'#e9e5ff',
    axis:'#2e1065',
    heatBase:'#ede9fe',
    heatChanged:'#6d28d9',
    colors:['#d97706','#6d28d9','#be123c','#1d4ed8','#0f766e','#b45309']
  },
  lum:{
    name:'Lum gi Yath',
    bg:'#f7fcf8',
    grid:'#dcfce7',
    axis:'#14532d',
    heatBase:'#dcfce7',
    heatChanged:'#15803d',
    colors:['#15803d','#65a30d','#92400e','#db2777','#0d9488','#ea580c']
  }
};

let nyisSteps=[];
let nyisHiddenVars=new Set();

function renderKuomSwatches(){
  const pal=NYIS_KUOM_PALETTES[nyisKuomEl.value]||NYIS_KUOM_PALETTES.lolwe;
  nyisSwatchesEl.replaceChildren();
  for(const c of pal.colors){
    const s=document.createElement('span');
    s.className='nyis-swatch';
    s.style.background=c;
    nyisSwatchesEl.appendChild(s);
  }
}

function parseNumericVal(str,type){
  if(type==='bool'||type==='adier_miriambo'){
    if(str==='adier')return 1;
    if(str==='miriambo')return 0;
  }
  if(/^[+-]?\\d+(?:\\.\\d+)?$/.test(str)){
    const n=Number(str);
    return Number.isFinite(n)?n:null;
  }
  return null;
}

function dholuoTypeName(t){
  if(t==='int')return 'namba_lilo';
  if(t==='float')return 'ratong';
  if(t==='bool')return 'adier_miriambo';
  if(t==='string')return 'wach';
  if(t==='null')return 'onge';
  if(t.startsWith('list'))return t.replace('list','jolist');
  if(t.startsWith('map'))return t.replace('map','mep');
  if(t.startsWith('set'))return t.replace('set','kanyakla');
  return t;
}

function buildNyisSeries(steps){
  const varMap=new Map();
  let totalChanges=0;
  for(let sIdx=0;sIdx<steps.length;sIdx++){
    const st=steps[sIdx];
    const seenThisStep=new Set();
    for(const sc of (st.scopes||[])){
      for(const v of (sc.vars||[])){
        if(v.type&& (v.type.startsWith('tich ')||v.type.startsWith('class ')||v.type.startsWith('interface ')||v.type.startsWith('module ')))continue;
        const key=sc.name==='Globals'?v.name:(sc.name+' :: '+v.name);
        if(seenThisStep.has(key))continue;
        seenThisStep.add(key);
        if(!varMap.has(key))varMap.set(key,{key,name:v.name,scope:sc.name,points:[],isNumeric:true});
        const rec=varMap.get(key);
        const num=parseNumericVal(v.value,v.type);
        if(num===null)rec.isNumeric=false;
        if(v.changed)totalChanges++;
        rec.points.push({
          step:sIdx+1,
          line:st.line||1,
          valueStr:v.value,
          type:dholuoTypeName(v.type||''),
          num,
          changed:Boolean(v.changed)
        });
      }
    }
  }
  return {vars:Array.from(varMap.values()),totalChanges};
}

function showNyisTip(ev,htmlLines){
  nyisTooltip.replaceChildren();
  for(const ln of htmlLines){
    const div=document.createElement('div');
    div.textContent=ln;
    nyisTooltip.appendChild(div);
  }
  nyisTooltip.style.display='block';
  nyisTooltip.style.left=Math.min(ev.clientX+12,window.innerWidth-260)+'px';
  nyisTooltip.style.top=Math.max(8,ev.clientY-16)+'px';
}
function hideNyisTip(){nyisTooltip.style.display='none';}

function renderNyisCharts(){
  renderKuomSwatches();
  nyisSummaryEl.replaceChildren();
  nyisVarsBarEl.replaceChildren();
  nyisLineWrap.replaceChildren();
  nyisMatrixWrap.replaceChildren();

  if(!window.d3){
    const e=document.createElement('div');
    e.className='nyis-empty';
    e.textContent='D3.js ok oyudore.';
    nyisLineWrap.appendChild(e);
    return;
  }

  const pal=NYIS_KUOM_PALETTES[nyisKuomEl.value]||NYIS_KUOM_PALETTES.lolwe;
  const {vars,totalChanges}=buildNyisSeries(nyisSteps);
  const stepCount=nyisSteps.length;

  const summaryItems=[
    ["Okang' duto",String(stepCount)],
    ['Gik ma ochan',String(vars.length)],
    ['Lokruok duto',String(totalChanges)],
    ['Kuom',pal.name]
  ];
  for(const [lbl,val] of summaryItems){
    const sp=document.createElement('span');
    const st=document.createElement('strong');
    st.textContent=lbl+': ';
    sp.appendChild(st);
    sp.appendChild(document.createTextNode(val));
    nyisSummaryEl.appendChild(sp);
  }

  if(vars.length===0||stepCount===0){
    const emp=document.createElement('div');
    emp.className='nyis-empty';
    emp.textContent="Onge lokruok mar gik ma oyudore e tich ni. Ket gik (kaka 'ket x = 1') mondo ine picha.";
    nyisLineWrap.appendChild(emp);
    return;
  }

  const colorMap=new Map();
  vars.forEach((v,i)=>colorMap.set(v.key,pal.colors[i%pal.colors.length]));

  const lbl=document.createElement('span');
  lbl.className='nyis-kuom-label';
  lbl.textContent="Nying' Gi:";
  nyisVarsBarEl.appendChild(lbl);
  for(const v of vars){
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='nyis-var-btn'+(nyisHiddenVars.has(v.key)?' off':'');
    const dot=document.createElement('span');
    dot.className='nyis-var-dot';
    dot.style.background=colorMap.get(v.key);
    btn.appendChild(dot);
    btn.appendChild(document.createTextNode(v.key+(v.isNumeric?'':' (wach)')));
    btn.onclick=()=>{
      if(nyisHiddenVars.has(v.key))nyisHiddenVars.delete(v.key);
      else nyisHiddenVars.add(v.key);
      renderNyisCharts();
    };
    nyisVarsBarEl.appendChild(btn);
  }

  const visibleVars=vars.filter(v=>!nyisHiddenVars.has(v.key));
  const numericVars=visibleVars.filter(v=>v.isNumeric&&v.points.length>0);

  // 1. D3 Line & Point Progression Chart (Numeric Variables)
  if(numericVars.length===0){
    const emp=document.createElement('div');
    emp.className='nyis-empty';
    emp.textContent="Onge namba ma oyudore e picha mar namba (ne ranyisi mar piny).";
    nyisLineWrap.appendChild(emp);
  }else{
    const W=Math.max(660,nyisLineWrap.clientWidth||720);
    const H=250;
    const m={top:18,right:24,bottom:40,left:56};
    const iw=W-m.left-m.right;
    const ih=H-m.top-m.bottom;

    const svg=d3.select(nyisLineWrap).append('svg')
      .attr('width',W).attr('height',H)
      .style('background',pal.bg)
      .style('display','block');
    const g=svg.append('g').attr('transform','translate('+m.left+','+m.top+')');

    const allNums=numericVars.flatMap(v=>v.points.map(p=>p.num));
    let yMin=d3.min(allNums);
    let yMax=d3.max(allNums);
    if(yMin===yMax){yMin-=1;yMax+=1;}
    const x=d3.scaleLinear().domain([1,Math.max(2,stepCount)]).range([0,iw]);
    const y=d3.scaleLinear().domain([yMin,yMax]).nice().range([ih,0]);

    // Horizontal gridlines
    g.append('g')
      .call(d3.axisLeft(y).ticks(5).tickSize(-iw).tickFormat(''))
      .call(ag=>ag.selectAll('line').attr('stroke',pal.grid).attr('stroke-dasharray','2,2'))
      .call(ag=>ag.select('.domain').remove());

    // Axes in Dholuo
    const xAxisG=g.append('g').attr('transform','translate(0,'+ih+')')
      .call(d3.axisBottom(x).ticks(Math.min(stepCount,10)).tickFormat(d=>String(Math.round(d))));
    xAxisG.selectAll('text,path,line').attr('stroke',pal.axis).attr('fill',pal.axis);

    const yAxisG=g.append('g').call(d3.axisLeft(y).ticks(5));
    yAxisG.selectAll('text,path,line').attr('stroke',pal.axis).attr('fill',pal.axis);

    svg.append('text')
      .attr('x',m.left+iw/2).attr('y',H-6)
      .attr('text-anchor','middle').attr('font-size','11px').attr('font-weight','600').attr('fill',pal.axis)
      .text("Okang' mar Tich");

    svg.append('text')
      .attr('transform','rotate(-90)')
      .attr('x',-(m.top+ih/2)).attr('y',14)
      .attr('text-anchor','middle').attr('font-size','11px').attr('font-weight','600').attr('fill',pal.axis)
      .text('Nengo');

    const lineGen=d3.line().x(d=>x(d.step)).y(d=>y(d.num));

    for(const v of numericVars){
      const col=colorMap.get(v.key);
      g.append('path')
        .datum(v.points)
        .attr('fill','none')
        .attr('stroke',col)
        .attr('stroke-width',2.2)
        .attr('d',lineGen);

      g.selectAll(null)
        .data(v.points)
        .enter()
        .append('circle')
        .attr('cx',d=>x(d.step))
        .attr('cy',d=>y(d.num))
        .attr('r',d=>d.changed?5:3.2)
        .attr('fill',d=>d.changed?col:'#fff')
        .attr('stroke',col)
        .attr('stroke-width',2)
        .style('cursor','pointer')
        .on('mousemove',(ev,d)=>{
          showNyisTip(ev,[
            "Nying': "+v.key,
            "Okang': "+d.step+" (Layn "+d.line+")",
            'Nengo: '+d.valueStr,
            'Kido: '+d.type+(d.changed?' · Olokore':'')
          ]);
        })
        .on('mouseleave',hideNyisTip)
        .on('click',(_ev,d)=>focusLocation('main',d.line,1));
    }
  }

  // 2. D3 State Change Matrix (All Variable Types)
  if(visibleVars.length>0){
    const rowH=24;
    const W=Math.max(660,nyisMatrixWrap.clientWidth||720);
    const m={top:14,right:20,bottom:34,left:130};
    const H=m.top+m.bottom+Math.max(1,visibleVars.length)*rowH;
    const iw=W-m.left-m.right;

    const svg=d3.select(nyisMatrixWrap).append('svg')
      .attr('width',W).attr('height',H)
      .style('background',pal.bg)
      .style('display','block');
    const g=svg.append('g').attr('transform','translate('+m.left+','+m.top+')');

    const stepIndices=d3.range(1,stepCount+1);
    const xBand=d3.scaleBand().domain(stepIndices).range([0,iw]).paddingInner(0.08);
    const yBand=d3.scaleBand().domain(visibleVars.map(v=>v.key)).range([0,visibleVars.length*rowH]).paddingInner(0.18);

    const cells=[];
    visibleVars.forEach((v,vIdx)=>{
      const col=colorMap.get(v.key);
      for(const pt of v.points){
        cells.push({vKey:v.key,col,pt,vIdx});
      }
    });

    g.selectAll('rect')
      .data(cells)
      .enter()
      .append('rect')
      .attr('x',d=>xBand(d.pt.step))
      .attr('y',d=>yBand(d.vKey))
      .attr('width',Math.max(3,xBand.bandwidth()))
      .attr('height',yBand.bandwidth())
      .attr('rx',2)
      .attr('fill',d=>d.pt.changed?d.col:pal.heatBase)
      .attr('stroke',d=>d.col)
      .attr('stroke-width',d=>d.pt.changed?1.2:0.5)
      .attr('opacity',d=>d.pt.changed?0.95:0.75)
      .style('cursor','pointer')
      .on('mousemove',(ev,d)=>{
        showNyisTip(ev,[
          "Nying': "+d.vKey,
          "Okang': "+d.pt.step+" (Layn "+d.pt.line+")",
          'Nengo: '+d.pt.valueStr,
          'Lokruok: '+(d.pt.changed?'Ee, olokore':'Oweyo mana kaka ne nitie')
        ]);
      })
      .on('mouseleave',hideNyisTip)
      .on('click',(_ev,d)=>focusLocation('main',d.pt.line,1));

    const yAxisG=g.append('g').call(d3.axisLeft(yBand));
    yAxisG.selectAll('text').attr('fill',pal.axis).attr('font-size','11px').attr('font-family','ui-monospace,monospace');
    yAxisG.selectAll('path,line').attr('stroke',pal.grid);

    const tickEvery=Math.max(1,Math.ceil(stepCount/12));
    const xAxisG=g.append('g').attr('transform','translate(0,'+(visibleVars.length*rowH)+')')
      .call(d3.axisBottom(xBand).tickValues(stepIndices.filter(s=>s===1||s===stepCount||s%tickEvery===0)));
    xAxisG.selectAll('text,path,line').attr('stroke',pal.axis).attr('fill',pal.axis);

    svg.append('text')
      .attr('x',m.left+iw/2).attr('y',H-5)
      .attr('text-anchor','middle').attr('font-size','11px').attr('font-weight','600').attr('fill',pal.axis)
      .text("Okang' mar Tich (Mar Rangi Motegno = Olokore)");
  }
}

async function openNyis(){
  if(isAbyProgram()){
    const r=await fetch('/api/abuya/debug',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code:getCode()})
    });
    const j=await r.json();
    const diags=mapAbyDiagnostics(j);
    applyMarkers(editor,diags);
    const stdout=j.execution&&Array.isArray(j.execution.stdout)?j.execution.stdout.join('\\n'):'';
    outEl.textContent=stdout||diags.map(d=>d.message).join('\\n');
    let prevRegs={};
    nyisSteps=(Array.isArray(j.snapshots)?j.snapshots:[]).map(s=>{
      const cur=s.registers||{};
      const vars=Object.entries(cur).map(([name,value])=>({
        name,
        value:String(value),
        type:'namba_lilo',
        changed:prevRegs[name]!==undefined&&prevRegs[name]!==String(value)
      }));
      prevRegs=Object.fromEntries(Object.entries(cur).map(([k,v])=>[k,String(v)]));
      return{
        line:s.line||1,
        scopes:[{name:s.fnName||'__main__',vars}]
      };
    });
    nyisHiddenVars.clear();
    nyisPanel.className='nyis-panel visible';
    renderNyisCharts();
    return;
  }
  const r=await fetch('/debug',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:getCode(),lang:lang.value||'luo'})
  });
  const j=await r.json();
  applyMarkers(editor,j.diagnostics);
  outEl.textContent=(j.stdout||'')+(j.stderr||'')+(j.error||'');
  nyisSteps=Array.isArray(j.steps)?j.steps:[];
  nyisHiddenVars.clear();
  nyisPanel.className='nyis-panel visible';
  renderNyisCharts();
}

document.getElementById('nyis-btn').onclick=openNyis;
document.getElementById('nyis-refresh').onclick=openNyis;
document.getElementById('nyis-close').onclick=()=>{nyisPanel.className='nyis-panel';hideNyisTip();};
nyisKuomEl.onchange=()=>{if(nyisPanel.classList.contains('visible'))renderNyisCharts();};
renderKuomSwatches();

// Visual Debugger Logic
const dbgPanel=document.getElementById('dbg-panel');
const dbgBar=document.getElementById('dbg-bar');
const dbgStatus=document.getElementById('dbg-status');
const dbgCounter=document.getElementById('dbg-step-counter');
const dbgScrubber=document.getElementById('dbg-scrubber');
const dbgStmtLabel=document.getElementById('dbg-stmt-label');
const dbgScopesEl=document.getElementById('dbg-scopes');
const dbgStackEl=document.getElementById('dbg-stack');
const dbgBpsEl=document.getElementById('dbg-bps');
const dbgStdoutEl=document.getElementById('dbg-stdout');
const dbgErrEl=document.getElementById('dbg-err');
const dbgContinueBtn=document.getElementById('dbg-continue');
const dbgOverBtn=document.getElementById('dbg-over');
const dbgIntoBtn=document.getElementById('dbg-into');
const dbgOutBtn=document.getElementById('dbg-out-btn');
const dbgBackBtn=document.getElementById('dbg-back');
const dbgRestartBtn=document.getElementById('dbg-restart');
const dbgStopBtn=document.getElementById('dbg-stop');

const breakpoints=new Set();
const expandedVars=new Set();
let dbgSteps=[];
let dbgIdx=0;
let dbgActive=false;
let dbgTruncated=false;
let dbgDecorationIds=[];

function refreshDebugDecorations(){
  if(!editor||!window.monaco)return;
  const model=editor.getModel();
  if(!model)return;
  const lineCount=model.getLineCount();
  const decos=[];
  for(const ln of Array.from(breakpoints).sort((a,b)=>a-b)){
    if(ln>=1&&ln<=lineCount){
      decos.push({
        range:new monaco.Range(ln,1,ln,1),
        options:{isWholeLine:false,glyphMarginClassName:'abuya-bp-glyph',glyphMarginHoverMessage:{value:'Breakpoint on line '+ln}}
      });
    }else{
      breakpoints.delete(ln);
    }
  }
  if(dbgActive&&dbgSteps[dbgIdx]){
    const cur=dbgSteps[dbgIdx];
    const ln=Math.min(Math.max(1,cur.line||1),lineCount);
    if(cur.event!=='finished'){
      decos.push({
        range:new monaco.Range(ln,1,ln,1),
        options:{
          isWholeLine:true,
          className:cur.event==='error'?'abuya-dbg-err-line':'abuya-dbg-line',
          glyphMarginClassName:'abuya-dbg-glyph'
        }
      });
    }
  }
  dbgDecorationIds=editor.deltaDecorations(dbgDecorationIds,decos);
}

function toggleBreakpoint(line){
  const ln=Number(line);
  if(!ln||ln<1)return;
  if(breakpoints.has(ln))breakpoints.delete(ln);
  else breakpoints.add(ln);
  refreshDebugDecorations();
  renderBreakpointList();
}

function renderBreakpointList(){
  dbgBpsEl.replaceChildren();
  const sorted=Array.from(breakpoints).sort((a,b)=>a-b);
  if(sorted.length===0){
    const li=document.createElement('li');
    li.className='dbg-empty';
    li.textContent='None (click editor gutter to toggle)';
    dbgBpsEl.appendChild(li);
    return;
  }
  for(const ln of sorted){
    const li=document.createElement('li');
    li.className='dbg-bp-item';
    const lbl=document.createElement('span');
    lbl.textContent='main.abu:'+ln;
    lbl.onclick=()=>focusLocation('main',ln,1);
    const rm=document.createElement('button');
    rm.type='button';
    rm.className='dbg-bp-remove';
    rm.textContent='×';
    rm.title='Remove breakpoint';
    rm.onclick=(ev)=>{ev.stopPropagation();toggleBreakpoint(ln);};
    li.appendChild(lbl);
    li.appendChild(rm);
    dbgBpsEl.appendChild(li);
  }
}

function buildVarNode(v,pathKey){
  const li=document.createElement('li');
  li.className='dbg-var-item'+(v.changed?' changed':'');
  const row=document.createElement('div');
  row.className='dbg-var-row';
  const left=document.createElement('div');
  left.className='dbg-var-left';

  const hasKids=Array.isArray(v.children)&&v.children.length>0;
  const isOpen=hasKids&&expandedVars.has(pathKey);
  if(hasKids){
    const tog=document.createElement('button');
    tog.type='button';
    tog.className='dbg-var-toggle';
    tog.textContent=isOpen?'▾':'▸';
    tog.setAttribute('aria-expanded',String(isOpen));
    tog.onclick=()=>{
      if(expandedVars.has(pathKey))expandedVars.delete(pathKey);
      else expandedVars.add(pathKey);
      renderDebuggerState();
    };
    left.appendChild(tog);
  }else{
    const sp=document.createElement('span');
    sp.className='dbg-var-toggle';
    sp.textContent='';
    left.appendChild(sp);
  }

  const nm=document.createElement('span');
  nm.className='dbg-var-name';
  nm.textContent=v.name;
  const eq=document.createElement('span');
  eq.className='dbg-var-eq';
  eq.textContent='=';
  const val=document.createElement('span');
  val.className='dbg-var-val';
  val.textContent=v.value;

  left.appendChild(nm);
  left.appendChild(eq);
  left.appendChild(val);

  const tp=document.createElement('span');
  tp.className='dbg-var-type';
  tp.textContent=v.type+(v.isConst?' · chik':'');

  row.appendChild(left);
  row.appendChild(tp);
  li.appendChild(row);

  if(isOpen){
    const ul=document.createElement('ul');
    ul.className='dbg-var-children';
    for(const child of v.children){
      ul.appendChild(buildVarNode(child,pathKey+'.'+child.name));
    }
    li.appendChild(ul);
  }
  return li;
}

function renderDebuggerState(){
  if(!dbgActive||dbgSteps.length===0)return;
  const frame=dbgSteps[dbgIdx];
  const lastIdx=dbgSteps.length-1;
  const atStart=dbgIdx<=0;
  const atEnd=dbgIdx>=lastIdx;

  dbgPanel.className='dbg-panel visible';
  dbgBar.className='dbg-bar'+(frame.event==='finished'?' finished':(frame.event==='error'?' error':''));

  if(frame.event==='finished'){
    dbgStatus.textContent=dbgTruncated?('Trace limit reached ('+dbgSteps.length+' steps)'):'Finished · execution complete';
  }else if(frame.event==='error'){
    dbgStatus.textContent='Paused on error · line '+frame.line;
  }else if(breakpoints.has(frame.line)){
    dbgStatus.textContent='Paused at breakpoint · line '+frame.line;
  }else{
    dbgStatus.textContent='Paused · line '+frame.line;
  }

  dbgCounter.textContent='Step '+(dbgIdx+1)+' / '+dbgSteps.length;
  dbgScrubber.max=String(lastIdx);
  dbgScrubber.value=String(dbgIdx);
  dbgStmtLabel.textContent=frame.stmtLabel||'';

  dbgContinueBtn.disabled=atEnd;
  dbgOverBtn.disabled=atEnd;
  dbgIntoBtn.disabled=atEnd;
  dbgOutBtn.disabled=atEnd;
  dbgBackBtn.disabled=atStart;

  dbgScopesEl.replaceChildren();
  const scopes=Array.isArray(frame.scopes)?frame.scopes:[];
  if(scopes.length===0){
    const p=document.createElement('p');
    p.className='dbg-empty';
    p.textContent='No variables in scope yet.';
    dbgScopesEl.appendChild(p);
  }else{
    for(let si=0;si<scopes.length;si++){
      const sc=scopes[si];
      const box=document.createElement('div');
      box.className='dbg-scope';
      const title=document.createElement('div');
      title.className='dbg-scope-name';
      title.textContent=sc.name;
      box.appendChild(title);
      if(!sc.vars||sc.vars.length===0){
        const emp=document.createElement('p');
        emp.className='dbg-empty';
        emp.textContent='No bindings in this scope yet.';
        box.appendChild(emp);
      }else{
        const ul=document.createElement('ul');
        ul.className='dbg-var-list';
        for(const v of sc.vars){
          ul.appendChild(buildVarNode(v,sc.name+'::'+v.name));
        }
        box.appendChild(ul);
      }
      dbgScopesEl.appendChild(box);
    }
  }

  dbgStackEl.replaceChildren();
  const frames=(Array.isArray(frame.stack)?frame.stack.slice().reverse():[]);
  const stackItems=frames.map(f=>({label:'tich '+f.name,line:f.line,isTop:false}));
  stackItems.push({label:'<module> '+(isAbyProgram()?(ex.value||'main.aby'):'main.abu'),line:frame.line,isTop:false});
  if(stackItems.length>0)stackItems[0].isTop=true;
  for(const sf of stackItems){
    const li=document.createElement('li');
    li.className='dbg-stack-item'+(sf.isTop?' top':'');
    const left=document.createElement('span');
    left.textContent=sf.label;
    const right=document.createElement('span');
    right.className='dbg-var-type';
    right.textContent='line '+sf.line;
    li.appendChild(left);
    li.appendChild(right);
    if(sf.line>0)li.onclick=()=>focusLocation('main',sf.line,1);
    dbgStackEl.appendChild(li);
  }

  renderBreakpointList();
  dbgStdoutEl.textContent=frame.stdout||'(no output yet)';
  if(frame.event==='error'&&frame.errorMessage){
    dbgErrEl.style.display='block';
    dbgErrEl.textContent=frame.errorMessage+(frame.errorHint?'\\nHint: '+frame.errorHint:'');
  }else{
    dbgErrEl.style.display='none';
    dbgErrEl.textContent='';
  }

  refreshDebugDecorations();
  if(editor&&frame.line>0&&frame.event!=='finished'){
    editor.revealLineInCenter(frame.line);
  }
}

function stopDebugger(){
  dbgActive=false;
  dbgSteps=[];
  dbgIdx=0;
  dbgPanel.className='dbg-panel';
  refreshDebugDecorations();
}

function findInitialStepIndex(){
  if(breakpoints.size>0){
    for(let i=0;i<dbgSteps.length;i++){
      if(dbgSteps[i].event==='step'&&breakpoints.has(dbgSteps[i].line))return i;
    }
  }
  return 0;
}

async function startDebugger(){
  clearMarkers(testEditor);
  resultsEl.className='results';
  resultsEl.replaceChildren();
  if(isAbyProgram()){
    const r=await fetch('/api/abuya/debug',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code:getCode()})
    });
    const j=await r.json();
    const diags=mapAbyDiagnostics(j);
    applyMarkers(editor,diags);
    if(!j.ok||!Array.isArray(j.snapshots)||j.snapshots.length===0){
      outEl.textContent=diags.map(d=>'line '+d.line+':'+d.col+' '+d.message).join('\\n')||'ABUYA debugger failed';
      stopDebugger();
      return;
    }
    const stdout=j.execution&&Array.isArray(j.execution.stdout)?j.execution.stdout.join('\\n'):'';
    let prevRegsByFn={};
    dbgSteps=j.snapshots.map((s,idx)=>{
      const ln=s.line||1;
      const prevRegs=prevRegsByFn[s.fnName]||{};
      const curRegs=s.registers||{};
      const vars=Object.entries(curRegs).map(([name,value])=>({
        name,
        value:String(value),
        type:'reg',
        changed:prevRegs[name]!==undefined&&prevRegs[name]!==String(value)
      }));
      prevRegsByFn[s.fnName]=Object.fromEntries(Object.entries(curRegs).map(([k,v])=>[k,String(v)]));
      const stepOut=Array.isArray(s.stdout)?s.stdout.join('\\n'):stdout;
      return{
        event:idx===j.snapshots.length-1?'finished':'step',
        line:ln,
        depth:s.fnName==='__main__'?0:1,
        stmtLabel:s.fnName+' @ip='+s.ip+' '+s.op.op+' (live='+s.liveHandles+' handles)',
        stdout:stepOut,
        stack:s.fnName==='__main__'?[]:[{name:s.fnName,line:ln}],
        scopes:[{name:'Registers ('+s.fnName+')',vars}]
      };
    });
    dbgTruncated=false;
    dbgActive=true;
    dbgIdx=findInitialStepIndex();
    const prof=j.profile||{};
    outEl.textContent='[ABUYA Profiler | steps='+(prof.totalSteps||0)+' drops='+(prof.dropCount||0)+' peakBytes='+(prof.peakLiveBytes||0)+']\\n'+(stdout?stdout+'\\n':'');
    renderDebuggerState();
    return;
  }
  const r=await fetch('/debug',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:getCode(),lang:lang.value})
  });
  const j=await r.json();
  applyMarkers(editor,j.diagnostics);
  outEl.textContent=(j.stdout||'')+(j.stderr||'')+(j.error||'');
  if(!Array.isArray(j.steps)||j.steps.length===0){
    stopDebugger();
    return;
  }
  dbgSteps=j.steps;
  dbgTruncated=Boolean(j.truncated);
  dbgActive=true;
  dbgIdx=findInitialStepIndex();
  renderDebuggerState();
}

function stepInto(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  dbgIdx+=1;
  renderDebuggerState();
}
function stepBack(){
  if(!dbgActive||dbgIdx<=0)return;
  dbgIdx-=1;
  renderDebuggerState();
}
function stepOver(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  const curDepth=dbgSteps[dbgIdx].depth;
  for(let i=dbgIdx+1;i<dbgSteps.length;i++){
    const f=dbgSteps[i];
    if(f.event==='finished'||f.event==='error'||breakpoints.has(f.line)||f.depth<=curDepth){
      dbgIdx=i;
      renderDebuggerState();
      return;
    }
  }
  dbgIdx=dbgSteps.length-1;
  renderDebuggerState();
}
function stepOut(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  const curDepth=dbgSteps[dbgIdx].depth;
  for(let i=dbgIdx+1;i<dbgSteps.length;i++){
    const f=dbgSteps[i];
    if(f.event==='finished'||f.event==='error'||breakpoints.has(f.line)||f.depth<curDepth){
      dbgIdx=i;
      renderDebuggerState();
      return;
    }
  }
  dbgIdx=dbgSteps.length-1;
  renderDebuggerState();
}
function continueDebug(){
  if(!dbgActive||dbgIdx>=dbgSteps.length-1)return;
  for(let i=dbgIdx+1;i<dbgSteps.length;i++){
    const f=dbgSteps[i];
    if(f.event==='finished'||f.event==='error'||breakpoints.has(f.line)){
      dbgIdx=i;
      renderDebuggerState();
      return;
    }
  }
  dbgIdx=dbgSteps.length-1;
  renderDebuggerState();
}

document.getElementById('debug-start').onclick=startDebugger;
dbgContinueBtn.onclick=continueDebug;
dbgOverBtn.onclick=stepOver;
dbgIntoBtn.onclick=stepInto;
dbgOutBtn.onclick=stepOut;
dbgBackBtn.onclick=stepBack;
dbgRestartBtn.onclick=()=>{if(dbgActive){dbgIdx=0;renderDebuggerState();}};
dbgStopBtn.onclick=stopDebugger;
dbgScrubber.oninput=()=>{
  if(!dbgActive)return;
  dbgIdx=Math.min(Math.max(0,Number(dbgScrubber.value)||0),dbgSteps.length-1);
  renderDebuggerState();
};

// Documentation Viewer Logic
const docsPanel=document.getElementById('docs-panel');
const toggleDocsBtn=document.getElementById('toggle-docs');
const docsCountsEl=document.getElementById('docs-counts');
const docsDisclaimerEl=document.getElementById('docs-disclaimer');
const docsControlsEl=document.getElementById('docs-controls');
const docsSearchEl=document.getElementById('docs-search');
const docsFiltersEl=document.getElementById('docs-cat-filters');
const docsContentEl=document.getElementById('docs-content');

let docsTab='syntax';
let docsFilter='all';
let docsQuery='';

docsCountsEl.textContent=
  DOCS_DATA.counts.total+' total Dholuo terminologies ('+
  DOCS_DATA.counts.entries+' keywords & operators · '+
  DOCS_DATA.counts.builtins+' built-in functions · '+
  DOCS_DATA.counts.stdlib_terms+' stdlib modules & methods)';
docsDisclaimerEl.textContent=DOCS_DATA.disclaimer;

toggleDocsBtn.onclick=()=>{
  const collapsed=docsPanel.classList.toggle('collapsed');
  toggleDocsBtn.textContent=collapsed?'Show Reference Guide':'Hide Reference Guide';
  toggleDocsBtn.setAttribute('aria-expanded',String(!collapsed));
};

document.querySelectorAll('.docs-tab').forEach(btn=>{
  btn.onclick=()=>{
    docsTab=btn.dataset.tab;
    docsFilter='all';
    document.querySelectorAll('.docs-tab').forEach(b=>{
      const on=b===btn;
      b.classList.toggle('active',on);
      b.setAttribute('aria-selected',String(on));
    });
    renderDocs();
  };
});

docsSearchEl.oninput=()=>{
  docsQuery=docsSearchEl.value.trim().toLowerCase();
  renderDocs();
};

function renderFilterButtons(options){
  docsFiltersEl.replaceChildren();
  for(const [val,label] of options){
    const b=document.createElement('button');
    b.type='button';
    b.className='filter-btn'+(docsFilter===val?' active':'');
    b.textContent=label;
    b.onclick=()=>{docsFilter=val;renderDocs();};
    docsFiltersEl.appendChild(b);
  }
}

function matchesQuery(item){
  if(!docsQuery)return true;
  const hay=[
    item.dholuo_term,
    ...(item.aliases||[]),
    item.english_concept,
    item.concept,
    item.term_gloss,
    item.proposed_dholuo_gloss,
    item.category,
    item.notes,
    item.example
  ].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(docsQuery);
}

function renderTermTable(items,showArity){
  if(items.length===0){
    const empty=document.createElement('div');
    empty.className='docs-empty';
    empty.textContent='No matching Dholuo terms found.';
    docsContentEl.appendChild(empty);
    return;
  }
  const wrap=document.createElement('div');
  wrap.className='vocab-table-wrap';
  const tbl=document.createElement('table');
  tbl.className='vocab-table';
  const thead=document.createElement('thead');
  const hrow=document.createElement('tr');
  for(const h of ['Dholuo Term','Conceptual Gloss','Language Concept','Status',showArity?'Arity & Example':'Example','']){
    const th=document.createElement('th');
    th.textContent=h;
    hrow.appendChild(th);
  }
  thead.appendChild(hrow);
  tbl.appendChild(thead);

  const tbody=document.createElement('tbody');
  for(const it of items){
    const tr=document.createElement('tr');

    const tdTerm=document.createElement('td');
    const mainTerm=document.createElement('span');
    mainTerm.className='term-dholuo';
    mainTerm.textContent=it.dholuo_term;
    tdTerm.appendChild(mainTerm);
    if(Array.isArray(it.aliases)&&it.aliases.length>0){
      const al=document.createElement('span');
      al.className='term-aliases';
      al.textContent='alias: '+it.aliases.join(', ');
      tdTerm.appendChild(al);
    }else if(it.proposed_dholuo_gloss){
      const al=document.createElement('span');
      al.className='term-aliases';
      al.textContent=it.proposed_dholuo_gloss;
      tdTerm.appendChild(al);
    }

    const tdGloss=document.createElement('td');
    const gText=document.createElement('div');
    gText.textContent=it.term_gloss||'';
    const gMeta=document.createElement('div');
    gMeta.className='term-meta';
    gMeta.textContent=[it.category,it.part_of_speech].filter(Boolean).join(' · ');
    tdGloss.appendChild(gText);
    if(gMeta.textContent)tdGloss.appendChild(gMeta);

    const tdConcept=document.createElement('td');
    const cMain=document.createElement('div');
    cMain.textContent=it.english_concept||it.concept||'';
    tdConcept.appendChild(cMain);
    if(it.notes){
      const cNote=document.createElement('div');
      cNote.className='term-meta';
      cNote.textContent=it.notes;
      tdConcept.appendChild(cNote);
    }

    const tdStatus=document.createElement('td');
    const isImpl=(it.implementation_status||'implemented')==='implemented';
    tdStatus.className=isImpl?'term-status-impl':'term-status-prop';
    tdStatus.textContent=isImpl?'Implemented':'Planned';

    const tdEx=document.createElement('td');
    if(showArity&&it.arity!==undefined){
      const ar=document.createElement('div');
      ar.className='term-meta';
      ar.textContent=Array.isArray(it.arity)?('arity: '+it.arity[0]+'..'+it.arity[1]):('arity: '+it.arity);
      tdEx.appendChild(ar);
    }
    const exCode=document.createElement('div');
    exCode.className='term-example';
    exCode.textContent=it.example||'';
    tdEx.appendChild(exCode);

    const tdAct=document.createElement('td');
    const insBtn=document.createElement('button');
    insBtn.type='button';
    insBtn.className='subtle';
    insBtn.textContent='Insert';
    insBtn.onclick=()=>{
      const snippet=it.example||it.dholuo_term;
      const isTestTerm=String(it.dholuo_term||'').startsWith('test.')||it.concept==='stdlib_test';
      insertSnippetIntoEditor(snippet,isTestTerm?'tests':undefined);
    };
    tdAct.appendChild(insBtn);

    tr.appendChild(tdTerm);
    tr.appendChild(tdGloss);
    tr.appendChild(tdConcept);
    tr.appendChild(tdStatus);
    tr.appendChild(tdEx);
    tr.appendChild(tdAct);
    tbody.appendChild(tr);
  }
  tbl.appendChild(tbody);
  wrap.appendChild(tbl);
  docsContentEl.appendChild(wrap);
}

function renderDocs(){
  docsContentEl.replaceChildren();
  docsControlsEl.style.display='flex';

  if(docsTab==='syntax'){
    const allSecs=DOCS_DATA.syntaxGuides||[];
    renderFilterButtons([
      ['all','All Sections ('+allSecs.length+')'],
      ['core','Core & Grammar'],
      ['types','Types & Collections'],
      ['control','Control, OOP & Match'],
      ['abuya','ABUYA (B·Y·U)'],
      ['concurrency','Actors & Data-Race'],
      ['science','Bio, ML & GPU'],
      ['tooling','Arch & Testing']
    ]);
    const filtered=allSecs.filter(sec=>{
      if(docsFilter!=='all'&&sec.category!==docsFilter)return false;
      if(!docsQuery)return true;
      const hay=[
        sec.title,
        sec.dholuoKeywords,
        sec.grammar,
        sec.summary,
        ...(sec.rules||[]),
        sec.code
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(docsQuery);
    });
    if(filtered.length===0){
      const empty=document.createElement('div');
      empty.className='docs-empty';
      empty.textContent='No matching syntax sections found.';
      docsContentEl.appendChild(empty);
      return;
    }
    const grid=document.createElement('div');
    grid.className='syntax-grid';
    for(const sec of filtered){
      const card=document.createElement('article');
      card.className='syntax-card';

      const head=document.createElement('div');
      head.className='syntax-card-head';
      const titleWrap=document.createElement('div');
      const h3=document.createElement('h3');
      h3.textContent=sec.title;
      const kw=document.createElement('div');
      kw.className='syntax-kw';
      kw.textContent=sec.dholuoKeywords;
      titleWrap.appendChild(h3);
      titleWrap.appendChild(kw);

      const ins=document.createElement('button');
      ins.type='button';
      ins.className='subtle';
      ins.textContent=sec.target==='tests'?'Insert in Tests':'Insert in Code';
      ins.onclick=()=>insertSnippetIntoEditor(sec.code,sec.target);

      head.appendChild(titleWrap);
      head.appendChild(ins);

      const desc=document.createElement('p');
      desc.className='syntax-desc';
      desc.textContent=sec.summary;

      card.appendChild(head);
      card.appendChild(desc);

      if(sec.grammar){
        const gr=document.createElement('div');
        gr.className='syntax-grammar';
        gr.textContent=sec.grammar;
        card.appendChild(gr);
      }

      if(Array.isArray(sec.rules)&&sec.rules.length>0){
        const ul=document.createElement('ul');
        ul.className='syntax-rules';
        for(const r of sec.rules){
          const li=document.createElement('li');
          li.textContent=r;
          ul.appendChild(li);
        }
        card.appendChild(ul);
      }

      const pre=document.createElement('pre');
      pre.className='syntax-code';
      pre.textContent=sec.code;

      card.appendChild(pre);
      grid.appendChild(card);
    }
    docsContentEl.appendChild(grid);
    return;
  }

  if(docsTab==='vocab'){
    renderFilterButtons([
      ['all','All ('+DOCS_DATA.counts.total+')'],
      ['implemented','Implemented'],
      ['proposed','Proposed'],
      ['keyword','Keywords'],
      ['operator','Operators'],
      ['literal','Literals'],
      ['type','Types'],
      ['builtin','Built-ins'],
      ['stdlib','Stdlib']
    ]);
    const allItems=[
      ...DOCS_DATA.entries,
      ...DOCS_DATA.builtins,
      ...DOCS_DATA.stdlib_terms
    ];
    const filtered=allItems.filter(it=>{
      if(!matchesQuery(it))return false;
      if(docsFilter==='all')return true;
      if(docsFilter==='implemented')return (it.implementation_status||'implemented')==='implemented';
      if(docsFilter==='proposed')return it.implementation_status==='proposed';
      return it.category===docsFilter;
    });
    renderTermTable(filtered,false);
    return;
  }

  if(docsTab==='builtins'){
    renderFilterButtons([
      ['all','All Built-ins ('+DOCS_DATA.builtins.length+')'],
      ['core','Core & Conversions'],
      ['concurrency','Concurrency & Interfaces']
    ]);
    const concConcepts=new Set(['spawn','join','chan','send','recv','close','implements','mutex']);
    const filtered=DOCS_DATA.builtins.filter(it=>{
      if(!matchesQuery(it))return false;
      const isConc=concConcepts.has(String(it.concept||''));
      if(docsFilter==='core')return !isConc;
      if(docsFilter==='concurrency')return isConc;
      return true;
    });
    renderTermTable(filtered,true);
    return;
  }

  if(docsTab==='phase1'){
    docsControlsEl.style.display='none';
    const reg=DOCS_DATA.phase1_spec_registry;
    if(!reg){
      const empty=document.createElement('div');
      empty.className='docs-empty';
      empty.textContent='Phase 1 specification registry unavailable.';
      docsContentEl.appendChild(empty);
      return;
    }
    const policy=document.createElement('p');
    policy.className='syntax-desc';
    policy.style.marginBottom='.75rem';
    policy.textContent=reg.linguistic_policy||'';
    docsContentEl.appendChild(policy);

    const h3c=document.createElement('h3');
    h3c.textContent='Proposed Native Constructs & Validation Status (Phase 1 v'+(reg.spec_version||'0.1.0')+')';
    h3c.style.margin='0 0 .5rem';
    h3c.style.fontSize='14px';
    docsContentEl.appendChild(h3c);

    const wrap1=document.createElement('div');
    wrap1.className='vocab-table-wrap';
    wrap1.style.marginBottom='1rem';
    const tbl1=document.createElement('table');
    tbl1.className='vocab-table';
    tbl1.innerHTML='<thead><tr><th>Construct</th><th>Proposed Meaning</th><th>Validation</th><th>Linguistic Origin</th><th>Example</th></tr></thead>';
    const tb1=document.createElement('tbody');
    for(const c of (reg.constructs||[])){
      const tr=document.createElement('tr');
      const td1=document.createElement('td');td1.innerHTML='<span class="term-dholuo"></span>';td1.firstChild.textContent=c.construct;
      const td2=document.createElement('td');td2.textContent=c.proposed_meaning;
      const td3=document.createElement('td');td3.className='term-status-prop';td3.textContent=String(c.validation_status||'pending').toUpperCase();
      const td4=document.createElement('td');td4.className='term-meta';td4.textContent=c.linguistic_origin||'';
      const td5=document.createElement('td');td5.className='term-example';td5.textContent=c.example||'';
      tr.append(td1,td2,td3,td4,td5);
      tb1.appendChild(tr);
    }
    tbl1.appendChild(tb1);
    wrap1.appendChild(tbl1);
    docsContentEl.appendChild(wrap1);

    const h3m=document.createElement('h3');
    h3m.textContent='Explicit Morphological Markers (Ownership & Effects)';
    h3m.style.margin='0 0 .5rem';
    h3m.style.fontSize='14px';
    docsContentEl.appendChild(h3m);

    const wrap2=document.createElement('div');
    wrap2.className='vocab-table-wrap';
    const tbl2=document.createElement('table');
    tbl2.className='vocab-table';
    tbl2.innerHTML='<thead><tr><th>Marker</th><th>Semantic Role</th><th>Status</th><th>Specification Note</th></tr></thead>';
    const tb2=document.createElement('tbody');
    for(const m of (reg.morphological_markers||[])){
      const tr=document.createElement('tr');
      const td1=document.createElement('td');td1.innerHTML='<span class="term-dholuo"></span>';td1.firstChild.textContent=m.marker;
      const td2=document.createElement('td');td2.textContent=m.meaning;
      const td3=document.createElement('td');td3.className='term-status-impl';td3.textContent=String(m.validation_status||'formal_convention');
      const td4=document.createElement('td');td4.className='term-meta';td4.textContent=m.note||'';
      tr.append(td1,td2,td3,td4);
      tb2.appendChild(tr);
    }
    tbl2.appendChild(tb2);
    wrap2.appendChild(tbl2);
    docsContentEl.appendChild(wrap2);
    return;
  }

  if(docsTab==='stdlib'){
    renderFilterButtons([
      ['all','All Stdlib ('+DOCS_DATA.stdlib_terms.length+')'],
      ['module','Modules (@...)'],
      ['function','Module Functions']
    ]);
    const filtered=DOCS_DATA.stdlib_terms.filter(it=>{
      if(!matchesQuery(it))return false;
      if(docsFilter==='all')return true;
      return it.part_of_speech===docsFilter;
    });
    renderTermTable(filtered,false);
  }
}

renderDocs();

require.config({paths:{vs:'/vendor/monaco/vs'}});
require(['vs/editor/editor.main'],function(){
  if(window.registerAbuyaMonaco){window.registerAbuyaMonaco(monaco);}
  const commonOpts={
    language:'abuya',
    theme:'abuya-light',
    fontSize:14,
    tabSize:4,
    insertSpaces:true,
    automaticLayout:true,
    minimap:{enabled:false},
    scrollBeyondLastLine:false,
    snippetSuggestions:'top'
  };
  editor=monaco.editor.create(document.getElementById('editor'),Object.assign({value:pendingCode,glyphMargin:true},commonOpts));
  testEditor=monaco.editor.create(document.getElementById('test-editor'),Object.assign({value:pendingTests},commonOpts));
  editor.onDidFocusEditorWidget(()=>{activeEditorKind='main';});
  testEditor.onDidFocusEditorWidget(()=>{activeEditorKind='tests';});
  editor.onDidChangeModelContent(()=>{
    clearMarkers(editor);
    updateMainFileLabel();
    if(dbgActive)stopDebugger();
    refreshDebugDecorations();
  });
  editor.onMouseDown(e=>{
    if(e.target&&e.target.type===monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN&&e.target.position){
      toggleBreakpoint(e.target.position.lineNumber);
    }
  });
  testEditor.onDidChangeModelContent(()=>clearMarkers(testEditor));
  editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.Enter,()=>runCode('interp'));
  testEditor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.Enter,runTests);
});
</script>`;

const app = express();

app.use("/vendor/monaco", express.static(path.join(ROOT, "node_modules", "monaco-editor", "min")));
app.use("/vendor/prism", express.static(path.join(ROOT, "node_modules", "prismjs")));
app.use("/vendor/d3", express.static(path.join(ROOT, "node_modules", "d3", "dist")));
app.use("/public", express.static(path.join(ROOT, "public")));

app.use("/api/ide", express.json({ limit: "50mb" }), createIdeRouter(ROOT));

app.use((req, res, next) => {
  const len = Number(req.headers["content-length"] || 0);
  if (len > 100_000) {
    res.status(413).json({ error: "program too large" });
    return;
  }
  next();
});

app.use(express.json({ limit: "100kb" }));

app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: "program too large" });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: "bad request" });
    return;
  }
  next(err);
});

app.get(["/playground", "/legacy"], (_req, res) => {
  const examples = loadExamples();
  const docs = loadDocsPayload();
  const html = PAGE
    .replace("__EXAMPLES__", JSON.stringify(examples).replace(/<\//g, "<\\/"))
    .replace("__DOCS_DATA__", JSON.stringify(docs).replace(/<\//g, "<\\/"))
    .replace("__DEFAULT_TESTS__", JSON.stringify(DEFAULT_TEST_TEMPLATE).replace(/<\//g, "<\\/"));
  res.status(200).type("text/html; charset=utf-8").send(html);
});

app.get("/api/docs", (_req, res) => {
  res.status(200).json(loadDocsPayload());
});

app.post("/api/phase1/analyze", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  res.status(200).json(analyzePhase1Source(req.body.code));
});

const abuyaLsp = new AbuyaLspServer(defaultTerminologyRegistry);

function toJsonSafe(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

app.get("/api/terminology", (_req, res) => {
  res.status(200).json(defaultTerminologyRegistry.toJSON());
});

app.post("/api/terminology/status", (req, res) => {
  const { surfaceOrId, status, note } = req.body ?? {};
  const validStatuses = ["pending", "provisional", "verified", "rejected", "formal_convention"];
  if (typeof surfaceOrId !== "string" || typeof status !== "string" || !validStatuses.includes(status)) {
    res.status(400).json({ error: "invalid surfaceOrId or status" });
    return;
  }
  const updated = defaultTerminologyRegistry.setValidationStatus(
    surfaceOrId,
    status as ValidationStatus,
    typeof note === "string" ? note : undefined,
  );
  if (!updated) {
    res.status(404).json({ error: "terminology construct not found" });
    return;
  }
  res.status(200).json(defaultTerminologyRegistry.toJSON());
});

app.get("/api/abuya/spec", (_req, res) => {
  res.status(200).json({
    identity: ABUYA_LANGUAGE_IDENTITY,
    precedence: PRATT_PRECEDENCE_TABLE,
    ebnf: FORMAL_EBNF_GRAMMAR,
    phases: ABUYA_PHASE_SPECS,
  });
});

app.get("/api/abuya/phases", (_req, res) => {
  res.status(200).json({
    specVersion: ABUYA_LANGUAGE_IDENTITY.specVersion,
    totalPhases: ABUYA_PHASE_SPECS.length,
    phases: ABUYA_PHASE_SPECS,
  });
});

app.post("/api/abuya/run", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const target =
    req.body.target === "wasm" || req.body.target === "llvm" || req.body.target === "all"
      ? req.body.target
      : "all";
  const capabilities = Array.isArray(req.body.capabilities)
    ? (req.body.capabilities as EffectKind[])
    : (["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "yath"] as EffectKind[]);
  const result = compileAndRunAbuya(req.body.code, {
    target,
    capabilities,
    optimize: req.body.optimize !== false,
    trace: req.body.trace === true,
  });
  res.status(200).json(
    toJsonSafe({
      ok: result.ok,
      stageFailed: result.stageFailed,
      lexErrors: result.lexErrors,
      parseErrors: result.parseErrors,
      semanticDiagnostics: result.semanticDiagnostics,
      ssaText: result.ssaText,
      ssaSvg: result.ssaSvg,
      ssaDot: result.ssaDot,
      ssaStats: result.ssa?.stats,
      mirText: result.mirText,
      optimizationStats: {
        ...result.mir?.optimizationStats,
        ssa: result.ssa?.stats,
      },
      disassembly: result.disassembly,
      abycBytesLength: result.abycBytes?.length ?? 0,
      wasmWat: result.wasm?.wat,
      wasmBytesBase64: result.wasm ? Buffer.from(result.wasm.bytes).toString("base64") : undefined,
      llvmIr: result.llvm?.ir,
      execution: result.execution,
      runtimeTrace: result.runtimeTrace,
    }),
  );
});

app.post("/api/abuya/export-dot", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const result = compileAndRunAbuya(req.body.code, {
    target: "vm",
    optimize: req.body.optimize !== false,
  });
  if (!result.ok || !result.ssaDot) {
    res.status(200).json(
      toJsonSafe({
        ok: false,
        stageFailed: result.stageFailed,
        lexErrors: result.lexErrors,
        parseErrors: result.parseErrors,
        semanticDiagnostics: result.semanticDiagnostics,
      }),
    );
    return;
  }
  const filename = typeof req.body.filename === "string" && req.body.filename.trim()
    ? req.body.filename.trim()
    : "abuya_ssa.dot";
  if (req.query.download === "1") {
    res.setHeader("Content-Disposition", `attachment; filename="${filename.replace(/"/g, "")}"`);
    res.status(200).type("text/vnd.graphviz; charset=utf-8").send(result.ssaDot + "\n");
    return;
  }
  res.status(200).json(
    toJsonSafe({
      ok: true,
      filename,
      dot: result.ssaDot,
      stats: result.ssa?.stats,
    }),
  );
});

app.post("/api/abuya/ast", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const mode = req.body.mode === "aby" || req.body.mode === "abu" ? req.body.mode : "auto";
  const title = typeof req.body.title === "string" ? req.body.title : undefined;
  const result = visualizeAbuyaAst(req.body.code, { mode, title });
  res.status(200).json(toJsonSafe(result));
});

app.post("/api/abuya/export-ast", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const format =
    req.body.format === "json" ||
    req.body.format === "svg" ||
    req.body.format === "dot" ||
    req.body.format === "ascii"
      ? req.body.format
      : "json";
  const mode = req.body.mode === "aby" || req.body.mode === "abu" ? req.body.mode : "auto";
  const title = typeof req.body.title === "string" ? req.body.title : "ABUYA Abstract Syntax Tree";
  const result = visualizeAbuyaAst(req.body.code, { mode, title });
  if (!result.ok || !result.tree) {
    res.status(200).json(
      toJsonSafe({
        ok: false,
        error: result.error ?? "Failed to generate AST visualization",
        lexErrors: result.lexErrors,
        parseErrors: result.parseErrors,
      }),
    );
    return;
  }

  const content =
    format === "json"
      ? result.json
      : format === "svg"
        ? result.svg
        : format === "dot"
          ? result.dot
          : result.ascii;
  const defaultName = `abuya-ast.${format === "ascii" ? "txt" : format}`;
  const rawName = typeof req.body.filename === "string" && req.body.filename.trim()
    ? req.body.filename.trim()
    : defaultName;
  const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const mime =
    format === "json"
      ? "application/json; charset=utf-8"
      : format === "svg"
        ? "image/svg+xml; charset=utf-8"
        : format === "dot"
          ? "text/vnd.graphviz; charset=utf-8"
          : "text/plain; charset=utf-8";

  if (req.query.download === "1") {
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    res.status(200).type(mime).send(content + "\n");
    return;
  }

  res.status(200).json(
    toJsonSafe({
      ok: true,
      format,
      filename: safeName,
      mimeType: mime,
      content,
      stats: result.tree.stats,
    }),
  );
});

app.post("/api/abuya/format", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  res.status(200).json({ formatted: formatAbuya(req.body.code) });
});

app.post("/api/abuya/lsp", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const uri = typeof req.body.uri === "string" ? req.body.uri : "file:///main.aby";
  const diagnostics = abuyaLsp.didOpen(uri, req.body.code, 1);
  const line = typeof req.body.line === "number" ? req.body.line : 1;
  const col = typeof req.body.col === "number" ? req.body.col : 1;
  res.status(200).json({
    diagnostics,
    symbols: abuyaLsp.getDocumentSymbols(uri),
    hover: abuyaLsp.hover(uri, line, col),
    completion: abuyaLsp.completion(uri, typeof req.body.prefix === "string" ? req.body.prefix : ""),
  });
});

app.post("/api/abuya/debug", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const capabilities = Array.isArray(req.body.capabilities)
    ? (req.body.capabilities as EffectKind[])
    : (["ler", "lok", "nyis", "neno", "sim", "mbui", "kanyo", "rieko", "yath"] as EffectKind[]);
  const compiled = compileAndRunAbuya(req.body.code, { target: "vm", capabilities });
  if (!compiled.ok || !compiled.bytecode) {
    res.status(200).json(toJsonSafe(compiled));
    return;
  }
  const profiler = new AbuyaDebuggerProfiler();
  const traced = profiler.runWithTrace(compiled.bytecode, { capabilities });
  res.status(200).json(toJsonSafe({ ok: traced.execution.ok, ...traced }));
});

app.post("/api/abuya/build", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const manifestToml =
    typeof req.body.manifest === "string"
      ? req.body.manifest
      : serializeAbuyaToml(createDefaultManifest("abuya-playground"));
  const artifact = buildAbuyaProject(manifestToml, req.body.code);
  res.status(200).json(
    toJsonSafe({
      ok: artifact.ok,
      manifest: artifact.manifest,
      lockfile: artifact.lockfile,
      sourceSha256: artifact.sourceSha256,
      execution: artifact.pipeline.execution,
    }),
  );
});

app.post("/run", async (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const opts = {
    timeoutSec: 5.0,
    maxOutputBytes: 65536,
    baseDir: EXAMPLES_DIR,
    lang: typeof req.body.lang === "string" ? req.body.lang : undefined,
  };
  const result = req.body.engine === "vm" ? await runBytecode(req.body.code, opts) : await runSource(req.body.code, opts);
  res.status(200).json(result);
});

app.post("/ndik", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const rep = lintDholuo(req.body.code);
  const diagnostics = rep.findings.map((f) => ({
    kind: "ndik",
    severity: f.severity === "ketho" ? ("error" as const) : ("warning" as const),
    message: `[${f.code}] ${f.message}`,
    hint: f.suggestion,
    line: f.line,
    col: f.col,
  }));
  res.status(200).json({ ...rep, diagnostics });
});

app.post("/compile", (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const target =
    req.body.target === "c" || req.body.target === "llvm" || req.body.target === "ssa"
      ? req.body.target
      : "wasm";
  const lang = typeof req.body.lang === "string" ? req.body.lang : "luo";
  try {
    const prog = parse(tokenize(req.body.code));
    const an = new Analyzer();
    an.analyze(prog);
    const diagnostics = [
      ...an.warnings.map((w) => w.toDiagnostic(lang, "warning")),
      ...an.errors.map((e) => e.toDiagnostic(lang, "error")),
    ];
    if (an.errors.length > 0) {
      res.status(200).json({
        ok: false,
        target,
        diagnostics,
        stderr: an.errors.map((e) => e.render(req.body.code, "main.abu", "error", lang)).join("\n"),
      });
      return;
    }
    if (target === "ssa") {
      const out = compileToSSA(prog);
      res.status(200).json({
        ok: true,
        target,
        ssa: out.ssa,
        ssaText: out.text,
        warnings: an.warnings.map((w) => w.msg),
        diagnostics,
      });
      return;
    }
    if (target === "wasm") {
      const out = compileToWasm(prog);
      res.status(200).json({
        ok: true,
        target,
        wasmBase64: Buffer.from(out.bytes).toString("base64"),
        text: out.text,
        warnings: out.warnings,
        diagnostics,
      });
      return;
    }
    if (target === "c") {
      const out = compileToC(prog);
      res.status(200).json({ ok: true, target, code: out.code, warnings: out.warnings, diagnostics });
      return;
    }
    const out = compileToLLVM(prog);
    const shouldVerify = req.body.verify !== false;
    const validation = shouldVerify
      ? validateLLVMIR(out.ir, {
          execute: req.body.execute === true,
          compileNative: req.body.compileNative === true,
        })
      : undefined;
    res.status(200).json({ ok: true, target, ir: out.ir, warnings: out.warnings, diagnostics, validation });
  } catch (ex) {
    if (ex instanceof AbuyaError) {
      res.status(200).json({
        ok: false,
        target,
        diagnostics: [ex.toDiagnostic(lang, "error")],
        stderr: ex.render(req.body.code, "main.abu", "error", lang),
      });
      return;
    }
    res.status(200).json({
      ok: false,
      target,
      error: ex instanceof Error ? ex.message : String(ex),
      diagnostics: [],
    });
  }
});

app.post("/debug", async (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const result = await debugSource(req.body.code, {
    timeoutSec: 5.0,
    maxOutputBytes: 65536,
    maxSteps: 1500,
    baseDir: EXAMPLES_DIR,
    lang: typeof req.body.lang === "string" ? req.body.lang : undefined,
  });
  res.status(200).json(result);
});

app.post("/test", async (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  if (req.body.tests !== undefined && typeof req.body.tests !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const result = await runTestSuite(req.body.code, req.body.tests ?? "", {
    timeoutSec: 5.0,
    maxOutputBytes: 65536,
    baseDir: EXAMPLES_DIR,
    lang: typeof req.body.lang === "string" ? req.body.lang : undefined,
  });
  res.status(200).json(result);
});

async function startServer() {
  const server = http.createServer(app);
  attachIdePtyWebSocket(server, ROOT);

  const clientDist = path.join(ROOT, "dist", "client");
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      configFile: path.join(ROOT, "vite.config.ts"),
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Abuya Studio IDE listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
