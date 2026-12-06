# Abuya — A Dholuo-Inspired Programming Language

> **Project status:** Alpha / 0.1.0-alpha (unreleased)  
> **Source extension:** `.abu`  
> **Current reference implementation:** Python  
> **Primary design goal:** make programming more approachable through a syntax vocabulary inspired by Dholuo (Luo).

Abuya is an experimental programming language whose source syntax uses proposed Dholuo words for many programming constructs. It combines a readable, indentation-based style with familiar programming concepts such as variables, functions, conditionals, loops, collections, modules, exceptions, classes, and concurrency.

The project is also a language-technology and terminology effort: its vocabulary is stored in a registry, and the implementation is designed so that terms can be reviewed and updated without rewriting the lexer. The long-term ambition is to build a useful programming environment that reflects Dholuo linguistic identity while remaining practical for software development.

**Important linguistic note:** the Dholuo terms in the current repository are engineering proposals, not validated translations. The vocabulary registry marks them as `unverified`; some constructs deliberately use `PENDING_*` placeholders. Abuya should therefore be described as *Dholuo-inspired* or *Dholuo-oriented*, not as an authoritative or fully translated Dholuo programming language, until fluent Dholuo speakers and linguists have reviewed the terminology.

---

## Contents

- [Project overview](#project-overview)
- [Design principles](#design-principles)
- [What the language looks like](#what-the-language-looks-like)
- [Keyword and terminology reference](#keyword-and-terminology-reference)
- [Language features](#language-features)
- [Types and data structures](#types-and-data-structures)
- [Functions and scope](#functions-and-scope)
- [Modules and imports](#modules-and-imports)
- [Errors and exceptions](#errors-and-exceptions)
- [Standard library](#standard-library)
- [Runtime, compiler, and developer tools](#runtime-compiler-and-developer-tools)
- [Getting started](#getting-started)
- [Command-line reference](#command-line-reference)
- [Example program](#example-program)
- [Project structure](#project-structure)
- [Testing and conformance](#testing-and-conformance)
- [Security and permissions](#security-and-permissions)
- [Current limitations and roadmap](#current-limitations-and-roadmap)
- [Dholuo terminology review](#dholuo-terminology-review)
- [Contributing](#contributing)
- [License](#license)

---

## Project overview

Abuya is a small, general-purpose, dynamically typed language. Its syntax is built around Dholuo-inspired words, while its runtime and tooling are implemented using conventional programming-language techniques.

The repository currently contains a working Python reference implementation with:

- A lexer and parser.
- An abstract syntax tree (AST).
- Semantic analysis and diagnostics.
- A tree-walking interpreter.
- A bytecode compiler and virtual machine for a supported core subset.
- Ahead-of-time compilation to C and WebAssembly for an integer/boolean subset.
- An experimental, not-yet-validated LLVM IR backend.
- A source formatter, debugger, and Language Server Protocol (LSP) implementation.
- A package manager and package registry client/server.
- A local browser-based playground.
- Native standard-library modules.
- Token and AST dumps, golden fixtures, and conformance tests.
- A VS Code extension containing syntax grammar and language-server client glue.

The Rust directory contains an early lexer/parser port draft. It has not yet been compiled or tested and is not the current runtime.

## Design principles

1. **Dholuo at the language surface.** Core language constructs use proposed Dholuo vocabulary where a candidate term exists.
2. **Readable source code.** Blocks are introduced with a colon and expressed using indentation rather than braces.
3. **A reviewable vocabulary.** Language terms live in a machine-readable registry, with validation status and review notes.
4. **A practical programming core.** The language supports common programming structures and data types rather than being only a demonstration of translated keywords.
5. **A replaceable implementation pipeline.** Lexing, parsing, analysis, interpretation, bytecode execution, and compilation are separate stages.
6. **Honest development status.** Experimental backends, unvalidated terms, and incomplete features are identified rather than presented as production-ready.

---

## What the language looks like

Abuya source files use the `.abu` extension by default. The following example demonstrates the proposed syntax:

```abuya
# A simple Abuya program

ket higa = 20
nyis higa

ka higa moloyo 18:
    nyis "Adult"
to:
    nyis "Minor"

tich add(a, b):
    dok a + b

nyis "2 + 3 =", add(2, 3)
```

The example uses these proposed forms:

- `ket` declares a variable.
- `nyis` displays output.
- `ka` begins a conditional.
- `to` introduces the alternative branch.
- `tich` declares a function.
- `dok` returns a value.

The vocabulary is provisional. See [Dholuo terminology review](#dholuo-terminology-review).

### Syntax conventions

- A block starts with `:` and its body is indented.
- Four spaces are used by the formatter for indentation.
- Tabs are not the intended indentation style.
- `#` begins a comment.
- Strings use ordinary quoted string syntax.
- Expressions use conventional arithmetic, comparison, assignment, and logical operators.
- Source files are UTF-8.

---

## Keyword and terminology reference

The following table summarizes selected terms currently proposed in `terminology/vocabulary.json`. Their meanings are intended as conceptual glosses, not authoritative linguistic definitions.

| Abuya form | Intended programming meaning | Registry gloss / note |
|---|---|---|
| `ket` | Declare a mutable variable (`let`) | put / place |
| `chik` | Declare a constant (`const`) | law / rule |
| `nyis` | Print or display a value | show / tell |
| `ka` | Conditional (`if`) | if / when |
| `to` | Alternative branch (`else`) | but / and then |
| `kinde` | `while` loop | time / when |
| `kendo` | Repeat a number of times | again |
| `sa` | Repeat-count unit used with `kendo` | time / occasion |
| `tich` | Function declaration (`func`) | work / task |
| `dok` | Return from a function | return / go back |
| `adier` | Boolean true | truth |
| `miriambo` | Boolean false | falsehood |
| `onge` | Null value | there is none |
| `kod` | Logical AND | with / and |
| `kata` | Logical OR | or / even |
| `ok` | Logical NOT | not |
| `wuok` | Break out of a loop | go out / exit |
| `dhi_nyime` | Continue to the next loop iteration | go forward |
| `moloyo` | Greater-than comparison | surpass / exceed |
| `kuom` | `for` iteration | on / about (proposal) |
| `e` | In / at, used in iteration syntax | in / at |
| `tem` | Begin a `try` block | try / test |
| `kawo` | Catch a thrown value or runtime error | take / catch |
| `chiw` | Throw a value | give / raise (proposal) |
| `kel` | Import a module | bring |
| `kaka` | Import alias introducer (`as`) | like / as |

### Selected built-ins

| Abuya form | Intended operation | Example |
|---|---|---|
| `kwan` | Length (`len`) | `kwan(jolist)` |
| `medi` | Add an item / push | `medi(jolist, 4)` |
| `tong` | Create a range from zero up to a limit | `tong(5)` |
| `wach` | Get map keys | `wach(m)` |
| `nigi` | Test whether a map key or set element exists | `nigi(m, "name")` |

Some language constructs do not yet have an approved proposed term. The source uses explicit markers such as `PENDING_CLASS`, `PENDING_MATCH`, and `PENDING_FINALLY`. These are temporary placeholders, not Dholuo words.

---

## Language features

The repository's current implementation and roadmap describe the following capabilities.

### Variables and constants

- `ket` declares a mutable variable.
- `chik` declares a constant.
- A declaration cannot be repeated in the same scope.
- Assignment updates an existing variable; it does not implicitly declare a new one.
- Assigning to a constant is an error.

Example:

```abuya
ket jina = "Abuya"
chik pi = 3.14
nyis jina
nyis pi
```

### Conditional execution

`ka` introduces a conditional block and `to` introduces the alternative branch.

```abuya
ket higa = 20

ka higa moloyo 18:
    nyis "Adult"
to:
    nyis "Minor"
```

Conditions must evaluate to booleans. Abuya does not use implicit truthiness.

### Loops

The language includes a `while`-style loop using `kinde`, a repeat construct using `kendo`, and collection iteration using `kuom`.

```abuya
ket i = 0
kinde i < 3:
    nyis i
    i = i + 1

kendo 3 sa:
    nyis "Hello"
```

Collection iteration uses the form:

```abuya
kuom item e items:
    nyis item
```

The loop supports `wuok` (break) and `dhi_nyime` (continue). The documented `for` loop iterates over a snapshot of the collection.

### Functions

Functions are declared using `tich`; `dok` returns a value.

```abuya
tich add(a, b):
    dok a + b

nyis add(2, 3)
```

The implementation supports first-class functions, lexical closures, recursion, and trailing default arguments. Functions are hoisted within a block. The interpreter enforces a recursion/call-depth limit.

### Exceptions

The language supports throwing values and catching thrown values or runtime errors:

```abuya
tem:
    chiw "Something went wrong"
kawo err:
    nyis err
```

The implementation also supports a `finally` construct through the current placeholder spelling `PENDING_FINALLY`. A finally block is intended to run when control leaves the protected block, including through return, throw, or loop control.

### Collections

The language supports:

- **Lists:** mutable, ordered, mixed-type collections with zero-based indexing.
- **Maps:** insertion-ordered key/value collections. Keys are restricted to integers or strings (and supported tuples); missing-key reads raise errors.
- **Tuples:** immutable, ordered, indexable, and iterable.
- **Sets:** insertion-ordered unique collections with supported element types and set operations.

Examples of the collection syntax include:

```abuya
ket names = ["Achieng", "Otieno"]
ket person = {"name": "Achieng", "age": 20}
ket pair = (10, "points")
ket unique = {1, 2, 3}
```

The empty-set form currently uses `PENDING_SET()`.

Supported collection operations include list concatenation, tuple concatenation, set union/difference/intersection, indexing, and membership/key checks, subject to the type rules in the language specification.

### Pattern matching

Pattern matching is implemented using placeholder forms:

- `PENDING_MATCH` begins a match statement.
- `PENDING_CASE` introduces an arm.

The documented pattern types include literals, wildcard patterns (`_`), name bindings, list patterns, tuple patterns, and alternatives. The first matching arm is selected; no matching arm is not itself an error.

### Classes and interfaces

Class declarations currently use `PENDING_CLASS`. The implementation supports methods, constructors named `init`, explicit `self`, fields assigned on instances, and single inheritance. Method lookup follows the inheritance chain.

Interfaces currently use `PENDING_INTERFACE`. They declare method signatures, and classes can list interfaces in their declaration. The implementation checks required methods and arity when a class is defined.

These placeholder spellings remain until terminology proposals are reviewed.

### Concurrency

The current design includes tasks backed by operating-system threads and channels for communication. The API surface still uses `PENDING_*` placeholder names for operations such as spawning, joining, creating channels, sending, receiving, and closing.

**Concurrency caution:** tasks share data; they are not isolated, and the implementation does not provide locks for shared mutable collections. Unsynchronised mutation can therefore cause data races. Channels are the preferred communication mechanism. Blocking channel operations have a timeout intended to expose deadlocks.

### Static analysis and diagnostics

Before execution, the front end performs semantic checks including:

- Undefined variable references.
- Constant reassignment.
- Duplicate declarations and parameters.
- Invalid function call arity where statically knowable.
- `dok` outside a function.
- Loop-control statements outside loops.
- Unreachable-code warnings.

Diagnostics are currently in English. The diagnostic catalogue supports translations, but Dholuo translations have not yet been supplied and validated.

---

## Types and data structures

The language is dynamically typed. The specification documents these core value categories:

- `int` — signed 64-bit integers; overflow is a runtime error.
- `float` — floating-point values.
- `bool` — boolean values.
- `string` — text values.
- `null` — absence of a value, represented by `onge`.
- Functions — callable values.

The language does not implicitly treat arbitrary values as booleans. Logical conditions and operators require boolean operands.

### Operators and semantics

The documented semantics include:

- Standard arithmetic and comparison operations.
- `/` for floating-point division.
- `//` and `%` for integer-only floor division and remainder.
- Division by zero as an error.
- `+` for string concatenation when both operands are strings.
- String repetition using `string * int`.
- Strict boolean/number equality: a boolean is not equal to a number merely because their underlying numeric values appear equivalent.

Lists use zero-based indexing and strict bounds checks. Strings are indexable but immutable.

---

## Functions and scope

Abuya uses lexical block scope for declarations and functions. Functions are first-class and support lexical closures. Recursive calls are supported, subject to the interpreter's call-depth limit.

Default arguments are supported when placed after required parameters:

```abuya
tich greet(name, greeting = "Hello"):
    nyis greeting, name
```

Default expressions are evaluated for each call in the function's scope.

---

## Modules and imports

A source module can be imported with `kel` and assigned an alias using `kaka`:

```abuya
kel "mathlib.abu" kaka mathlib
```

The imported file is evaluated once and cached in its own scope. Its top-level members are accessed through the alias:

```abuya
nyis mathlib.some_function()
```

Import paths are resolved relative to the importing file. Circular imports are rejected.

The repository also contains package-management commands for local-path packages and a token-protected registry workflow. Local package versions are pinned by SHA-256 hashes in `abuya.lock`, and hashes are checked on import.

---

## Errors and exceptions

Abuya reports lexical, parsing, semantic, and runtime errors. The command-line tools display diagnostics with source context. The exception system allows a program to throw values and catch them.

The project includes a diagnostic message catalogue in `terminology/messages.json`. Its translation fields are not yet populated with validated Dholuo translations. When a requested translation is unavailable, the runtime falls back to English.

---

## Standard library

Native modules are imported using the `@` module names:

```abuya
kel "@math" kaka math
nyis math.sqrt(25)
```

The current documented modules are:

| Module | Main capabilities |
|---|---|
| `@math` | `sqrt`, `sin`, `cos`, `exp`, `floor`, `ceil`, `abs`, `pow`, `log`; constants such as `pi` and `euler` |
| `@stats` | `sum`, `mean`, `median`, `variance`, `stdev`, `min`, `max` |
| `@string` | Case conversion, trimming, splitting, joining, replacement, containment, prefix/suffix checks, conversions |
| `@json` | JSON parsing and serialization |
| `@bio` | DNA complement/reverse complement, transcription, GC content, Hamming distance, translation, k-mers, FASTA parsing |
| `@linalg` | Dot product, matrix multiplication, transpose |
| `@ml` | Linear fitting and prediction using least squares |
| `@sqlite` | SQLite open, execute, and query operations |
| `@fs` | Text-file reading/writing and existence checks; requires filesystem permission |
| `@net` | HTTP/HTTPS GET; requires network permission and has request limits |

Standard-library function names are English placeholders pending terminology review. The repository does not currently provide neural-network/GPU/tensor facilities, FASTQ processing, sequence alignment, phylogenetics, HTTP servers, regular expressions, date/time utilities, or a comprehensive concurrency library.

---

## Runtime, compiler, and developer tools

### Execution pipeline

The Python reference implementation follows a conventional language pipeline:

1. **Lexing:** source text is converted into tokens using the vocabulary registry.
2. **Parsing:** tokens are converted into an abstract syntax tree.
3. **Semantic analysis:** declarations, names, control flow, and other static rules are checked.
4. **Execution:** the AST is run by the tree-walking interpreter, or compiled to bytecode for the supported VM subset.
5. **Optional compilation:** supported programs can be compiled ahead of time to selected targets.

### Execution modes and backends

- **Interpreter:** the main reference execution path.
- **Bytecode VM:** available for a supported core subset. Unsupported constructs produce a VM-specific error rather than silently changing execution.
- **C backend:** compiles a supported integer/boolean subset to C; native compilation uses `gcc` or `cc`.
- **WebAssembly backend:** emits WebAssembly for the supported subset.
- **WebAssembly HTML output:** creates a self-contained HTML runner for supported programs.
- **LLVM IR backend:** experimental and explicitly unvalidated; do not treat it as production-ready.

### Developer tooling

The repository includes:

- **Formatter:** token-based formatting, four-space indentation, and preservation of comments and blank lines.
- **Debugger:** stdin-driven debugger with breakpoints, stepping, continuing, variable inspection, locals, and backtrace commands.
- **LSP server:** diagnostics, hover information, completion, definition lookup, and formatting.
- **VS Code extension:** generated syntax grammar and a client that connects to the Abuya language server. The repository notes that it has not yet been exercised inside VS Code.
- **REPL:** interactive execution.
- **Playground:** local browser-based editor/execution environment with token protection and process resource limits.
- **Package tools:** local package initialization, adding, installation, verification, publishing, and registry access.
- **Token/AST dumps:** JSON representations used for inspection and cross-implementation golden tests.

---

## Getting started

### Requirements

The current reference implementation is Python-based. Use Python 3 and run commands from the repository root. Some optional operations require additional system tools:

- `gcc` or `cc` for native C compilation.
- Node.js for the documented WebAssembly runner.
- Rust tooling only if working on the unfinished Rust port.

### Run the acceptance example

From the repository root:

```bash
python3 -m abuya run examples/acceptance.abu
```

Run the same example through the supported bytecode VM:

```bash
python3 -m abuya run --vm examples/acceptance.abu
```

Check a source file without executing it:

```bash
python3 -m abuya check examples/acceptance.abu
```

### Build a native executable

```bash
python3 -m abuya build examples/acceptance.abu -o /tmp/abuya-example
/tmp/abuya-example
```

Native compilation is limited to the backend's supported subset.

### Run the test suite

```bash
python3 -m unittest discover -s tests -p "test_*.py" -t .
```

---

## Command-line reference

The executable can be invoked as `python3 -m abuya` from the repository root, or as `abuya` when the package is installed and its command is available on `PATH`.

| Command | Purpose |
|---|---|
| `abuya run FILE.abu` | Run a source file with the interpreter |
| `abuya run FILE.abu --vm` | Run using the bytecode VM for supported constructs |
| `abuya check FILE.abu` | Perform front-end and semantic checks |
| `abuya fmt FILE.abu` | Format source and write formatted text to standard output |
| `abuya fmt FILE.abu --write` | Format and update the source file |
| `abuya fmt FILE.abu --check` | Check whether the file is already formatted |
| `abuya dis FILE.abu` | Disassemble supported bytecode |
| `abuya debug FILE.abu -b LINE` | Start the debugger with a breakpoint |
| `abuya build FILE.abu` | Build using the default native target |
| `abuya build FILE.abu --target c` | Emit C source |
| `abuya build FILE.abu --target wasm` | Emit WebAssembly |
| `abuya build FILE.abu --target wasm-html` | Generate an HTML WebAssembly runner |
| `abuya build FILE.abu --target llvm` | Emit experimental, unvalidated LLVM IR |
| `abuya repl` | Start the interactive REPL |
| `abuya lsp` | Start the language server on standard input/output |
| `abuya pkg ...` | Manage packages |
| `abuya registry ...` | Run or interact with registry operations |
| `abuya playground` | Start the local playground |
| `abuya tokens FILE.abu` | Print token JSON |
| `abuya ast FILE.abu` | Print AST JSON |
| `abuya terms` | Display the terminology registry |
| `abuya terms --check` | Validate registry structure |
| `abuya version` | Display the language version |

Filesystem and network access are permission-gated:

```bash
python3 -m abuya run program.abu --allow-fs
python3 -m abuya run program.abu --allow-net
```

The `--lang` option selects diagnostic language. `en` is available; `luo` currently falls back to English where Dholuo translations are missing.

---

## Example program

The following is the repository's acceptance-example style, showing declarations, output, a conditional, repetition, functions, recursion, and a `while`-style loop:

```abuya
# Example: basic Abuya programming constructs

ket higa = 20
nyis higa

ka higa moloyo 18:
    nyis "Adult"
to:
    nyis "Minor"

kendo 5 sa:
    nyis "Hello"

tich add(a, b):
    dok a + b

nyis "2 + 3 * 4 =", add(2, 3 * 4)

tich fact(n):
    ka n <= 1:
        dok 1
    dok n * fact(n - 1)

ket i = 0
kinde i < 3:
    i = i + 1
    nyis "i =", i

nyis "10! =", fact(10)
```

Save the code as `examples/hello.abu` and run:

```bash
python3 -m abuya run examples/hello.abu
```

---

## Project structure

```text
abuya/
├── abuya/                  # Python language implementation
│   ├── lexer.py            # Tokenization and vocabulary loading
│   ├── parser.py           # Parser
│   ├── ast_nodes.py        # AST node definitions
│   ├── semantic.py         # Static semantic analysis
│   ├── interpreter.py      # Tree-walking interpreter
│   ├── vm.py               # Bytecode compiler and VM
│   ├── native.py            # Native compilation backends
│   ├── stdlib.py            # Native standard-library modules
│   ├── formatter.py         # Source formatter
│   ├── debugger.py          # Debugger
│   ├── lsp.py               # Language Server Protocol server
│   ├── pkg.py               # Package management
│   └── playground.py        # Local playground
├── docs/
│   ├── english/             # English language and tooling documentation
│   └── dholuo/              # Reserved for reviewed Dholuo documentation
├── examples/                # Example Abuya programs
├── terminology/
│   ├── vocabulary.json      # Proposed language terms and validation status
│   ├── messages.json        # Diagnostic message catalogue
│   ├── review_process.md    # Term review workflow
│   └── review_sheet.md     # Material for language reviewers
├── tests/                   # Unit, conformance, and golden tests
├── scripts/                 # Vocabulary and tooling generation scripts
├── rust/                    # Draft Rust lexer/parser port
├── vscode-extension/        # VS Code syntax and LSP integration
├── ROADMAP.md
├── CHANGELOG.md
└── README.md
```

---

## Testing and conformance

The repository includes unit tests, conformance programs, expected-output/error fixtures, and golden JSON dumps for tokens and ASTs.

The test suite is used to check that language behavior remains consistent across changes. The VM is tested for output equivalence with the interpreter on supported conformance programs. The C and WebAssembly backends have differential tests for their supported subset.

When changing the language:

1. Add or update a `.abu` conformance program.
2. Add the expected output or error fixture.
3. Update golden token/AST fixtures if the syntax or AST representation changes.
4. Run the full Python test suite.
5. Keep interpreter, VM, and backend support boundaries explicit.

The golden dumps are also intended to serve as a compatibility contract for future implementations, including the planned Rust port.

---

## Security and permissions

Abuya's filesystem and network modules are disabled unless explicitly enabled with command-line permissions. The local playground does not grant those permissions and executes code in a subprocess with CPU, memory, and time limits.

These controls are sensible defaults, **not a security-audited sandbox**. The repository states that no independent security review has been completed. The playground should not be exposed publicly as a secure multi-user execution service without a proper security review and additional hardening.

---

## Current limitations and roadmap

Abuya is an alpha project. Syntax, terminology, and implementation details may change before a stable release.

The repository's roadmap identifies these outstanding areas:

1. **Dholuo terminology validation:** the most important language-design dependency. Every proposed term needs review by fluent speakers and, where appropriate, linguists. Dholuo documentation and diagnostic translations remain pending.
2. **Rust implementation:** the existing Rust lexer/parser is a draft and has not been compiled or tested. It must be brought into conformance with the Python implementation and golden fixtures.
3. **Runtime and VM coverage:** the VM does not yet support every interpreter feature, including several advanced constructs. The roadmap calls for broader VM coverage.
4. **Type-system evolution:** generics are not implemented; optional static type annotations would be needed before a meaningful generics design.
5. **Concurrency safety:** shared mutable data is not protected by locks or task isolation. Data-race protection and potentially async/await remain future work.
6. **Compiler backends:** the LLVM backend needs validation with real LLVM tooling. C and WebAssembly compilation cover only a restricted integer/boolean subset.
7. **Scientific and AI capabilities:** the current bioinformatics, linear algebra, and machine-learning modules are basic. FASTQ, sequence alignment, phylogenetics, tensors, neural networks, and GPU support are not implemented.
8. **Browser-based compilation:** a more complete in-browser compiler depends on the Rust/WebAssembly work.
9. **Release readiness:** security auditing, fuzzing, cross-platform builds, reliable benchmarks, and public-launch preparation remain outstanding.

Consult `ROADMAP.md`, `CHANGELOG.md`, and `docs/english/` for the repository's detailed status. Because this is alpha software, users should expect changes and should not assume every backend or feature has identical coverage.

---

## Dholuo terminology review

The vocabulary registry is central to Abuya's identity and should be treated as a living linguistic resource.

Each registry entry records information such as:

- The English programming concept.
- The proposed Dholuo surface form.
- A conceptual gloss and part of speech.
- Dialect information, where available.
- Validation status.
- Reviewer comments.
- Example syntax.
- Whether a term is a placeholder.

At the time represented by this repository, the vocabulary file explicitly labels its status as a proposal that has **not been linguistically validated**. The dialect is unspecified and entries are marked unverified. Some programming concepts have no proposed term and use `PENDING_*` markers.

### How to contribute terminology

1. Read `terminology/review_process.md`.
2. Consult `terminology/review_sheet.md`.
3. Review the proposed term in context, not only as an isolated word.
4. Consider grammar, natural usage, dialect, spelling, and whether the term is understandable as a programming instruction.
5. Record reviewer comments and validation evidence.
6. Do not mark a term as validated without an appropriate fluent-speaker review process.

The Dholuo documentation directory is intentionally reserved for content written or reviewed by fluent Dholuo speakers. Automated translation or unreviewed guesses should not be presented as authoritative language documentation.

---

## Contributing

Contributions are welcome in implementation, testing, documentation, tooling, and terminology review.

Before submitting a change:

- Read `CONTRIBUTING.md`.
- Check `ROADMAP.md` for known limitations and project priorities.
- Keep terminology proposals clearly marked as unverified until reviewed.
- Add tests for new language behavior.
- Update the specification and examples when syntax or semantics change.
- Avoid claiming support for a backend or feature beyond what is tested.
- Preserve compatibility fixtures where possible, or update them deliberately when a language change is intended.

For terminology contributions, follow the review process in `terminology/` rather than adding unsupported translations directly to the language.

---

## License

See the repository's `LICENSE` file for the applicable license and terms.

---

## Project summary

Abuya is an experimental programming language project that brings Dholuo-inspired vocabulary into a conventional programming-language environment. It already has a substantial Python reference implementation and a growing set of developer tools, but its linguistic foundation remains provisional. Its most important next step is careful validation of the proposed vocabulary with fluent Dholuo speakers, alongside continued work on runtime completeness, compiler backends, safety, and portability.

**Abuya's guiding idea is simple: programming should be able to speak in the languages and cultural contexts of the people who use it.**
