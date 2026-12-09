import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileCode2,
  Filter,
  Flame,
  Layers,
  Palette,
  Play,
  Search,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";

export type PuonjruokCategory = "all" | "syntax" | "types" | "effects" | "stdlib" | "lexicon";

export interface PuonjruokDocItem {
  id: string;
  dholuoKeyword: string;
  englishConcept: string;
  category: "syntax" | "types" | "effects" | "stdlib" | "lexicon";
  pronunciation?: string;
  summary: string;
  grammar: string;
  description: string;
  codeSnippet: string;
  rules: string[];
  relatedKeywords: string[];
  themeColorClass?: string;
}

export const PUONJRUOK_DOCUMENTATION_ITEMS: PuonjruokDocItem[] = [
  {
    id: "tich",
    dholuoKeyword: "tich",
    englishConcept: "Function Declaration",
    category: "syntax",
    pronunciation: "[titʃ] (+ATR)",
    summary: "Declares a callable unit of code, optionally annotated with capabilities/effects (!{...}).",
    grammar: "tich <nying>(<param>: <Kido>, ...) -> <DuokoKido> !{<thuolo>} { ... }",
    description:
      "In Abuya, every function is declared using 'tich' (work / task / function). Functions are pure by default unless annotated with capability effects in !{...}. In the Lolwe-Dusk theme, 'tich' is highlighted in Sunset Coral (#F43F5E).",
    codeSnippet: `// Ranyisi mar tich (Function Declaration)
tich kwano_ngeso(kar_kwano: Namba64, dwaro: Namba64) -> Namba64 !{ler} {
    chik ngeso: Namba64 = kar_kwano * 2;
    ka ngeso moloyo dwaro {
        dwoko ngeso;
    } to {
        dwoko dwaro;
    }
}`,
    rules: [
      "Functions must specify explicit parameter types.",
      "Return type is declared after '->'.",
      "Effect capabilities are enclosed in '!{...}' (e.g. !{ler}, !{lok, nyis}).",
      "Values are returned using 'dwoko' or 'dok'.",
    ],
    relatedKeywords: ["dwoko", "dok", "tich_machiegni", "!{ler}"],
    themeColorClass: "text-[#F43F5E]",
  },
  {
    id: "dok_dwoko",
    dholuoKeyword: "dok / dwoko",
    englishConcept: "Return Statement",
    category: "syntax",
    pronunciation: "[dɔk] / [dwɔkɔ]",
    summary: "Returns control and an optional result value from the active function to its caller.",
    grammar: "dwoko <gima_iduoko>; | dok <gima_iduoko>;",
    description:
      "'dwoko' (to reply / return value) or 'dok' (to return / go back) terminates function execution, transfers ownership of the return value, and automatically cleans up region memory handles.",
    codeSnippet: `tich nyis_adier(n: Namba64) -> AdierMiriambo !{ler} {
    ka n > 0 {
        dwoko adier;
    } to {
        dok miriambo;
    }
}`,
    rules: [
      "'dwoko' and 'dok' are interchangeable canonical synonyms.",
      "Automatically deallocates all local stack-owned region blocks.",
      "In Lolwe-Dusk theme, return statements shine in Sunset Coral.",
    ],
    relatedKeywords: ["tich", "Yie", "Ketho"],
    themeColorClass: "text-[#F43F5E]",
  },
  {
    id: "miyo_chiw",
    dholuoKeyword: "miyo / chiw",
    englishConcept: "Coroutine & Generator Yield",
    category: "syntax",
    pronunciation: "[mijo] / [tʃiw]",
    summary: "Yields a continuous sequence or stream value from a coroutine without exiting.",
    grammar: "miyo <wach_machon>; | chiw <wach_machon>;",
    description:
      "'miyo' (to give / grant / yield) and 'chiw' suspend the coroutine execution frame and produce an intermediate value to the consumer stream. Highlighted in Radiant Sunset Gold (#F59E0B) under Lolwe-Dusk.",
    codeSnippet: `// Coroutine generator in pure Dholuo
miyo kwano_nyaka(ngato: Namba64) -> Namba64 !{lok} {
    ket i: Namba64 = 0;
    kinde i < ngato {
        miyo i;
        i = i + 1;
    }
}`,
    rules: [
      "Can only be used inside coroutine/stream function contexts.",
      "Preserves local binding state between sequential yield calls.",
      "Highlighted distinctly in Lolwe-Dusk theme as gold.",
    ],
    relatedKeywords: ["tich", "chiw_achiel", "chiw_oko"],
    themeColorClass: "text-[#F59E0B]",
  },
  {
    id: "ket_chik_chwech",
    dholuoKeyword: "ket / chik / chwech",
    englishConcept: "Variable & Constant Bindings",
    category: "syntax",
    pronunciation: "[kɛt] / [tʃik] / [tʃwɛtʃ]",
    summary: "Declares mutable variables ('ket'), immutable constants ('chik'), or sequence bindings ('chwech').",
    grammar: "ket <nying>: <Kido> = <kar_giko>;\nchik <NYING>: <Kido> = <kar_giko>;\nchwech <nying>: <Kido> = <kar_giko>;",
    description:
      "'ket' binds mutable state that can be re-assigned. 'chik' creates an immutable constant binding. 'chwech' creates a new owned binding. In Lolwe-Dusk, variable bindings shine in Lake Turquoise (#2DD4BF).",
    codeSnippet: `chik KWAN_MOLOYO: Namba64 = 1000;
ket kar_kwan: Namba64 = 42;
chwech nying: Wach = "Lolwe";

kar_kwan = kar_kwan + 1;
nyis nying, kar_kwan;`,
    rules: [
      "'chik' constants cannot be re-assigned once initialized.",
      "'ket' variables can be mutated with standard assignment (=, +=, -=).",
      "Mutating 'ket' bindings requires the '!{lok}' effect capability.",
    ],
    relatedKeywords: ["!{lok}", "!{ler}", "Wach", "Namba64"],
    themeColorClass: "text-[#2DD4BF]",
  },
  {
    id: "ka_to",
    dholuoKeyword: "ka ... to ... to_ka",
    englishConcept: "Conditionals (If / Else)",
    category: "syntax",
    pronunciation: "[ka] ... [tɔ]",
    summary: "Branching control flow based on boolean expressions or pattern evaluation.",
    grammar: "ka <ranyisi_mar_adier> { ... } to_ka <ranyisi2> { ... } to { ... }",
    description:
      "'ka' (if / when) tests an AdierMiriambo expression. If true, the block evaluates. 'to_ka' (else if) provides sequential branches, and 'to' (else / but / then) handles fallback cases. Highlighted in Twilight Amethyst (#C084FC) in Lolwe-Dusk.",
    codeSnippet: `tich pimo_higni(higni: Namba64) -> Wach !{ler} {
    ka higni >= 18 {
        dwoko "Jaduong' / Ng'ama dongo";
    } to_ka higni >= 13 {
        dwoko "Rawera";
    } to {
        dwoko "Nyakathi / Nyathi";
    }
}`,
    rules: [
      "Condition must evaluate to type 'AdierMiriambo' (adier / miriambo).",
      "Braces '{ ... }' are required around block bodies.",
      "Branches can be expressions returning a value when typed.",
    ],
    relatedKeywords: ["adier", "miriambo", "pimo", "kaka_ni"],
    themeColorClass: "text-[#C084FC]",
  },
  {
    id: "pimo_kaka_ni",
    dholuoKeyword: "pimo ... kaka_ni",
    englishConcept: "Pattern Matching & Match Case",
    category: "syntax",
    pronunciation: "[pimɔ] ... [kaka ni]",
    summary: "Exhaustive algebraic pattern matching on sum types and enum values.",
    grammar: "pimo <gima_ipimo> {\n    kaka_ni <Ranyisi1> => <tich1>,\n    kaka_ni <Ranyisi2> => <tich2>,\n    to => <default_tich>\n}",
    description:
      "'pimo' (to measure / inspect / match) tests algebraic sum types such as Duoko (Result) or Yiero (Option) and binds internal payload variables exhaustively.",
    codeSnippet: `tich lony_duoko(res: Duoko<Namba64, Wach>) -> Wach !{ler} {
    pimo res {
        kaka_ni Yie(kwan) => "Ber: kwan en " + str_som(kwan),
        kaka_ni Ketho(keth) => "Ketho: " + keth,
        to => "Duoko ma ok ong'ere"
    }
}`,
    rules: [
      "Checks for match exhaustiveness at compilation time.",
      "Allows deconstructing ADTs like Yie(v), Ketho(err), Nitie(x), Onge.",
      "Fallback arm uses 'to => ...'.",
    ],
    relatedKeywords: ["Duoko", "Yiero", "Yie", "Ketho"],
    themeColorClass: "text-[#C084FC]",
  },
  {
    id: "kinde_kuom",
    dholuoKeyword: "kinde / kuom / kendo",
    englishConcept: "Loops & Iterations",
    category: "syntax",
    pronunciation: "[kinde] / [kwɔm]",
    summary: "Loops and iterators for repeating actions over ranges, sequences, and condition checks.",
    grammar: "kinde <adier_kondishon> { ... }\nkuom <gik> e <chan> { ... }\nkendo <kwan> { ... }",
    description:
      "'kinde' (time / while) evaluates while its condition holds. 'kuom ... e' (in / for-each) iterates through each element of a Chan collection. 'kendo' (repeat n times) provides fixed loops.",
    codeSnippet: `tich kwano_riw(gir_kwan: Chan<Namba64>) -> Namba64 !{lok} {
    ket kwan_duto: Namba64 = 0;
    kuom k e gir_kwan {
        kwan_duto = kwan_duto + k;
    }
    dwoko kwan_duto;
}`,
    rules: [
      "'wuok' exits early from the loop (break).",
      "'dhi_nyime' proceeds to the next iteration immediately (continue).",
      "Supports bounds-checked iterators across slices and arrays.",
    ],
    relatedKeywords: ["wuok", "dhi_nyime", "Chan"],
    themeColorClass: "text-[#C084FC]",
  },
  {
    id: "tem_kawo_gikone",
    dholuoKeyword: "tem / kawo / gikone",
    englishConcept: "Error Handling (Try / Catch / Finally)",
    category: "syntax",
    pronunciation: "[tɛm] / [kawɔ] / [gikɔnɛ]",
    summary: "Structured exception handling and guaranteed resource cleanup blocks.",
    grammar: "tem {\n    <tich_mar_temo>;\n} kawo(keth: KethoKit) {\n    <kony_ketho>;\n} gikone {\n    <gikone_chulo>;\n}",
    description:
      "'tem' (try / attempt) protects hazardous blocks. If an error occurs, 'kawo' (catch / receive) intercepts it. 'gikone' (finally / at the end) guarantees execution before returning.",
    codeSnippet: `tem {
    chwech som_kwan: Namba64 = 100 / kar_pog;
    nyis "Duoko:", som_kwan;
} kawo(keth: Wach) {
    nyis "Ok nyal pogo gi zero:", keth;
} gikone {
    nyis "Tich mar pogo oserumo.";
}`,
    rules: [
      "'gikone' block is guaranteed to execute even if an exception or early return occurs.",
      "Pairs seamlessly with Duoko<T, E> algebraic errors.",
    ],
    relatedKeywords: ["Duoko", "Ketho", "tich"],
    themeColorClass: "text-[#38BDF8]",
  },
  {
    id: "kido_struct",
    dholuoKeyword: "kido / kido_kit",
    englishConcept: "Struct & Record Definition",
    category: "types",
    pronunciation: "[kidɔ] (+ATR)",
    summary: "Defines strongly typed composite data structures and records.",
    grammar: "kido <NyingKido> {\n    <mwandu1>: <Kido1>,\n    <mwandu2>: <Kido2>,\n}",
    description:
      "'kido' (character / structure / appearance / shape) declares a custom struct with named fields and static type safety. In Lolwe-Dusk, highlighted in Luminous Sky Blue (#38BDF8).",
    codeSnippet: `kido Ngato {
    nying: Wach,
    higni: Namba64,
    en_japwounj: AdierMiriambo,
}

tich chwe_ngato() -> Ngato !{ler} {
    dwoko Ngato {
        nying: "Akinyi",
        higni: 24,
        en_japwounj: adier,
    };
}`,
    rules: [
      "Field names are followed by a colon ':' and their type.",
      "Instances are initialized using struct literals.",
      "Fields are accessed with dot notation: 'ngato.nying'.",
    ],
    relatedKeywords: ["chik_tich", "kido_gik", "Wach", "Namba64"],
    themeColorClass: "text-[#38BDF8]",
  },
  {
    id: "namba_types",
    dholuoKeyword: "Namba64 / Ratong64",
    englishConcept: "Numeric Primitive Types",
    category: "types",
    pronunciation: "[namba] / [ratɔŋ]",
    summary: "Exact 64-bit integer ('Namba64') and double-precision float ('Ratong64').",
    grammar: "x: Namba64 = 42;\ny: Ratong64 = 3.14159;",
    description:
      "Abuya provides native fixed-width numeric types: 'Namba8', 'Namba16', 'Namba32', 'Namba64', 'Namba128' for signed integers; 'Kwan64' for unsigned; and 'Ratong32', 'Ratong64' for floating-point.",
    codeSnippet: `chik PI: Ratong64 = 3.141592653589793;
ket higni: Namba64 = 2026;
chik bayo: Ratong64 = PI * 2.0;`,
    rules: [
      "Namba64 is the default signed integer for arithmetic and indexing.",
      "Ratong64 follows IEEE 754 double precision standard.",
      "Conversions are explicit via math_kwano() or casting.",
    ],
    relatedKeywords: ["Ratong32", "Kwan64", "Namba32"],
    themeColorClass: "text-[#FBBF24]",
  },
  {
    id: "wach_type",
    dholuoKeyword: "Wach",
    englishConcept: "UTF-8 Text String",
    category: "types",
    pronunciation: "[watʃ]",
    summary: "Immutable, safe UTF-8 encoded text string type with length and slice support.",
    grammar: "chwech s: Wach = \"Nam Lolwe\";",
    description:
      "'Wach' (word / message / speech / string) represents immutable UTF-8 text with automatic reference tracking and safe substring slicing.",
    codeSnippet: `chwech piny: Wach = "Nam Lolwe";
chwech duoko: Wach = piny + " en ataro maduong'";
nyis duoko;`,
    rules: [
      "Enclosed in double quotes '\"...\"'.",
      "Concatenation with '+' creates a new Wach instance.",
      "Standard library '@str' provides functions like str_som(), str_lok(), str_pog().",
    ],
    relatedKeywords: ["@str", "str_som", "str_lok"],
    themeColorClass: "text-[#34D399]",
  },
  {
    id: "adiermiriambo_type",
    dholuoKeyword: "AdierMiriambo",
    englishConcept: "Boolean Type (adier / miriambo)",
    category: "types",
    pronunciation: "[adier miriambɔ]",
    summary: "Boolean type with two states: 'adier' (true) and 'miriambo' (false).",
    grammar: "en_adier: AdierMiriambo = adier; // kata miriambo",
    description:
      "Abuya boolean logic uses authentic Dholuo words: 'adier' (truth) and 'miriambo' (falsehood / lie). Logical operators include 'kod' (and), 'kata' (or), and 'ok' (not).",
    codeSnippet: `tich en_mbero(kwan: Namba64) -> AdierMiriambo !{ler} {
    ka kwan > 0 kod (kwan % 2 == 0) {
        dwoko adier;
    } to {
        dok miriambo;
    }
}`,
    rules: [
      "Literals are 'adier' (true) and 'miriambo' (false).",
      "'kod' = boolean AND, 'kata' = boolean OR, 'ok' = boolean NOT.",
      "Relational operators: 'moloyo' (>), 'tin_moloyo' (<), 'romre' (==).",
    ],
    relatedKeywords: ["adier", "miriambo", "kod", "kata", "ok"],
    themeColorClass: "text-[#34D399]",
  },
  {
    id: "duoko_adt",
    dholuoKeyword: "Duoko<T, E>",
    englishConcept: "Result Sum Type (Yie / Ketho)",
    category: "types",
    pronunciation: "[dwɔkɔ]",
    summary: "Algebraic sum type for robust error handling with 'Yie(value)' and 'Ketho(err)'.",
    grammar: "Duoko<T, E> = Yie(T) | Ketho(E);",
    description:
      "'Duoko' encapsulates computations that may succeed with 'Yie' (accepted / success) or fail with 'Ketho' (damage / error / fault).",
    codeSnippet: `tich pog_kwan(a: Namba64, b: Namba64) -> Duoko<Namba64, Wach> !{ler} {
    ka b == 0 {
        dwoko Ketho("Ok nyal pogo namba gi zero");
    } to {
        dwoko Yie(a / b);
    }
}`,
    rules: [
      "'Yie(v)' wraps a successful value.",
      "'Ketho(e)' wraps an error payload.",
      "Destructured safely via 'pimo ... kaka_ni'.",
    ],
    relatedKeywords: ["Yie", "Ketho", "Yiero", "pimo"],
    themeColorClass: "text-[#F472B6]",
  },
  {
    id: "thuolo_ler",
    dholuoKeyword: "!{ler}",
    englishConcept: "Pure Computation Capability",
    category: "effects",
    pronunciation: "[lɛr] (Clean / Pure)",
    summary: "Guarantees that a function has zero observable side effects and is memory-pure.",
    grammar: "tich <nying>(...) -> <Duoko> !{ler} { ... }",
    description:
      "'!{ler}' (pure / clean / light) declares mathematical purity. The function cannot mutate external memory, perform I/O, or allocate unchecked global state. Compilers can safely memoize, parallelize, or vectorize '!{ler}' functions.",
    codeSnippet: `// Pure function with guaranteed referential transparency
tich math_fib(n: Namba64) -> Namba64 !{ler} {
    ka n <= 1 {
        dwoko n;
    } to {
        dwoko math_fib(n - 1) + math_fib(n - 2);
    }
}`,
    rules: [
      "Cannot call functions with !{lok}, !{nyis}, or !{mbui}.",
      "Cannot mutate global variables or write to file systems.",
      "Eligible for compiler constant-folding and SSA dead-code elimination.",
    ],
    relatedKeywords: ["!{lok}", "!{nyis}", "tich"],
    themeColorClass: "text-[#38BDF8]",
  },
  {
    id: "thuolo_lok_nyis",
    dholuoKeyword: "!{lok} / !{nyis}",
    englishConcept: "State Mutation & Console I/O Capabilities",
    category: "effects",
    pronunciation: "[lɔk] (Change) / [ɲis] (Display)",
    summary: "Permits in-place heap memory mutations ('!{lok}') and console terminal output ('!{nyis}').",
    grammar: "!{lok} | !{nyis} | !{lok, nyis}",
    description:
      "'!{lok}' allows mutating variables and updating memory structures. '!{nyis}' allows calling the 'nyis' statement to emit messages to stdout or the bottom IDE console.",
    codeSnippet: `tich mupir_kwano(chan: Chan<Namba64>) -> Namba64 !{lok, nyis} {
    ket kwan: Namba64 = 0;
    kuom val e chan {
        kwan = kwan + val;
    }
    nyis "Kar kwan duto:", kwan;
    dwoko kwan;
}`,
    rules: [
      "Functions without !{nyis} cannot invoke 'nyis'.",
      "Functions without !{lok} cannot re-assign outer variables or mutate buffers.",
    ],
    relatedKeywords: ["!{ler}", "!{sawa}", "nyis"],
    themeColorClass: "text-[#38BDF8]",
  },
  {
    id: "thuolo_yath",
    dholuoKeyword: "!{yath}",
    englishConcept: "Bioinformatics Acceleration Capability",
    category: "effects",
    pronunciation: "[jaθ] (Medicine / Herb / Bio)",
    summary: "Enables hardware-accelerated genomic and bioinformatics pipeline operations.",
    grammar: "tich <nying>(...) -> <Kido> !{yath} { ... }",
    description:
      "'!{yath}' authorizes execution of specialized genomic and phylogenetic algorithms: FASTA streaming, GC content computation, DNA-to-RNA transcription, Reverse complement, p-distance matrices, and Neighbor-Joining phylogenetic trees.",
    codeSnippet: `tich nono_dna(raw_fasta: Wach) -> Ratong64 !{yath, nyis} {
    chwech seq: Wach = yath_som_fasta(raw_fasta);
    chwech gc: Ratong64 = yath_gc(seq);
    nyis "GC Content mar DNA:", gc;
    dwoko gc;
}`,
    rules: [
      "Required to invoke any 'yath_*' built-in or module method.",
      "Hardware SIMD/WASM vectorization enabled under !{yath}.",
    ],
    relatedKeywords: ["@yath", "yath_som_fasta", "yath_gc"],
    themeColorClass: "text-[#38BDF8]",
  },
  {
    id: "thuolo_neno",
    dholuoKeyword: "!{neno}",
    englishConcept: "UI/UX Design Token & Telemetry Capability",
    category: "effects",
    pronunciation: "[nɛnɔ] (Vision / Observation)",
    summary: "Authorizes registering UI design tokens, WCAG contrast audits, and rendering layout grids.",
    grammar: "tich <nying>(...) -> <Kido> !{neno} { ... }",
    description:
      "'!{neno}' enables frontend design system definitions directly inside Abuya: color palettes, modular typography scales, responsive grids, and automated WCAG 2.1 AA/AAA accessibility scoring.",
    codeSnippet: `tich ger_lolwe_theme() -> Wach !{neno} {
    ui_rangi_kit("#090E17", "#E0E7FF", "#38BDF8");
    chik contrast: Ratong64 = ui_contrast("#38BDF8", "#090E17");
    dwoko "Theme Registered with contrast: " + str_som(contrast);
}`,
    rules: [
      "Required for calling ui_rangi_kit, ui_contrast, ui_type_scale, ui_component.",
      "Feeds real-time design telemetry to the IDE Neno preview pane.",
    ],
    relatedKeywords: ["ui_contrast", "ui_rangi_kit", "ui_type_scale"],
    themeColorClass: "text-[#38BDF8]",
  },
  {
    id: "stdlib_c_ffi",
    dholuoKeyword: "@c (C Standard Library FFI)",
    englishConcept: "POSIX & C Runtime Interface",
    category: "stdlib",
    pronunciation: "[at c]",
    summary: "Direct zero-overhead foreign function interface to C runtime and POSIX system calls.",
    grammar: "c_printf(fmt: Wach, ...);\nc_malloc(size: Namba64) -> Namba64;\nc_time() -> Namba64;",
    description:
      "Abuya embeds complete C standard library capabilities: stdio ('c_printf', 'c_puts', 'c_snprintf'), stdlib ('c_malloc', 'c_free', 'c_qsort'), math ('c_sin', 'c_cos', 'c_sqrt', 'c_pow'), string ('c_strlen', 'c_memcpy'), and time ('c_time', 'c_clock').",
    codeSnippet: `tich c_interop_demo(n: Namba64) -> Namba64 !{lok, nyis} {
    c_printf("Loso gi C runtime: %ld\\n", n);
    chik root: Ratong64 = c_sqrt(144.0);
    nyis "Square root via C lib:", root;
    dwoko 0;
}`,
    rules: [
      "All C functions map to real C symbols when compiled to Native or WASM.",
      "Enforces safe memory boundary validation in the Abuya VM.",
    ],
    relatedKeywords: ["c_printf", "c_malloc", "c_free", "c_sqrt"],
    themeColorClass: "text-[#A78BFA]",
  },
  {
    id: "stdlib_yath_bio",
    dholuoKeyword: "@yath (Bioinformatics Module)",
    englishConcept: "Genomics & Phylogenetics Library",
    category: "stdlib",
    pronunciation: "[at jaθ]",
    summary: "Complete suite for sequence parsing, alignment, distance computation, and tree generation.",
    grammar: "yath_som_fasta(raw: Wach) -> Wach;\nyath_gc(seq: Wach) -> Ratong64;\nyath_p_bor(seqA: Wach, seqB: Wach) -> Ratong64;\nyath_nj(labels: Chan, matrix: Chan) -> Wach;",
    description:
      "Native African genomic algorithms library: parse FASTA records, compute GC percentage, transcribe DNA to RNA, compute Hamming / p-distance matrices, and synthesize phylogenetic trees in Newick format.",
    codeSnippet: `tich somo_gik() -> Wach !{yath, nyis} {
    chik fasta: Wach = ">seq1\\nATGCATGCATGC";
    chik seq: Wach = yath_som_fasta(fasta);
    chik gc: Ratong64 = yath_gc(seq);
    nyis "GC:", gc;
    dwoko seq;
}`,
    rules: [
      "Requires '!{yath}' capability on calling functions.",
      "Runs on both Abuya VM and compiled WebAssembly binaries.",
    ],
    relatedKeywords: ["yath_som_fasta", "yath_gc", "!{yath}"],
    themeColorClass: "text-[#A78BFA]",
  },
  {
    id: "lexicon_terms",
    dholuoKeyword: "Weche Glossary (Terminology)",
    englishConcept: "Dholuo Programming Lexicon",
    category: "lexicon",
    pronunciation: "[wetʃe]",
    summary: "Authentic Dholuo terms mapped to computer science and programming concepts.",
    grammar: "rieko (refactor) | kano (persist) | chwech (create) | nyiso (display)",
    description:
      "Abuya is built on authentic Dholuo linguistic taxonomy: 'rieko' for refactoring, 'dok' for return, 'nyis' for display/print, 'adier' for true, 'miriambo' for false, 'kwano' for count/calculate, 'chan' for array/list, and 'kido' for type/struct.",
    codeSnippet: `// Pure Dholuo vocabulary example
tich rieko_chenro(raw_kwan: Namba64) -> Namba64 !{ler} {
    chik kwan_manyien: Namba64 = raw_kwan * 10;
    dwoko kwan_manyien;
}`,
    rules: [
      "Follows +ATR / -ATR vowel harmony conventions.",
      "Zero borrowed English keywords allowed in source programs.",
    ],
    relatedKeywords: ["rieko", "dok", "nyis", "chwech"],
    themeColorClass: "text-[#34D399]",
  },
];

interface PuonjruokProps {
  compact?: boolean;
  onInsertCode?: (snippet: string) => void;
  onOpenFile?: (path: string) => void;
  onSelectKeyword?: (keyword: string) => void;
}

export const Puonjruok: React.FC<PuonjruokProps> = ({
  compact = false,
  onInsertCode,
  onOpenFile,
  onSelectKeyword,
}) => {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<PuonjruokCategory>("all");
  const [selectedId, setSelectedId] = useState<string>("tich");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PUONJRUOK_DOCUMENTATION_ITEMS.filter((item) => {
      if (activeCategory !== "all" && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.dholuoKeyword.toLowerCase().includes(q) ||
        item.englishConcept.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.grammar.toLowerCase().includes(q) ||
        item.rules.some((r) => r.toLowerCase().includes(q)) ||
        item.relatedKeywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [search, activeCategory]);

  const activeDoc = useMemo(() => {
    return (
      PUONJRUOK_DOCUMENTATION_ITEMS.find((it) => it.id === selectedId) ??
      filteredItems[0] ??
      PUONJRUOK_DOCUMENTATION_ITEMS[0]
    );
  }, [selectedId, filteredItems]);

  const handleCopy = (snippet: string, id: string) => {
    void navigator.clipboard?.writeText(snippet);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (compact) {
    return (
      <div className="flex h-full flex-col overflow-hidden text-xs">
        {/* Compact Header & Search */}
        <div className="border-b border-[#1F242D] bg-[#0A0D12] p-2 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-bold text-[#2DD4BF]">
              <BookOpen size={13} />
              <span>Puonjruok (Dholuo Docs)</span>
            </div>
            <span className="rounded bg-[#161A21] px-1.5 py-0.5 text-[9px] font-mono text-slate-400">
              {filteredItems.length} topics
            </span>
          </div>

          <div className="relative">
            <Search size={11} className="absolute left-2 top-2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Dholuo grammar (tich, dok, !{ler})..."
              className="w-full rounded border border-[#1F242D] bg-[#101318] py-1 pl-6 pr-2 text-[10px] text-slate-200 placeholder:text-slate-500 focus:border-[#2DD4BF] focus:outline-none"
            />
          </div>

          {/* Quick Category filter buttons */}
          <div className="flex flex-wrap gap-1 text-[9px]">
            {(
              [
                { id: "all", label: "Duto" },
                { id: "syntax", label: "Chike" },
                { id: "types", label: "Kido" },
                { id: "effects", label: "Thuolo" },
                { id: "stdlib", label: "@c / @yath" },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`rounded px-1.5 py-0.5 font-medium transition ${
                  activeCategory === cat.id
                    ? "bg-[#2DD4BF]/20 text-[#2DD4BF] border border-[#2DD4BF]/50"
                    : "bg-[#161A21] text-slate-400 hover:text-slate-200"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Compact List and Expanded Card */}
        <div className="min-h-0 flex-1 overflow-auto p-2 space-y-2">
          {filteredItems.map((item) => {
            const isSelected = item.id === activeDoc.id;
            return (
              <div
                key={item.id}
                className={`rounded border transition ${
                  isSelected
                    ? "border-[#2DD4BF]/60 bg-[#121820]"
                    : "border-[#1F242D] bg-[#0A0D12] hover:border-slate-700 hover:bg-[#10141B]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className="flex w-full items-start justify-between p-2 text-left"
                >
                  <div className="min-w-0 pr-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-mono font-bold text-[11px] ${item.themeColorClass ?? "text-[#2DD4BF]"}`}>
                        {item.dholuoKeyword}
                      </span>
                      <span className="text-[10px] text-slate-400">· {item.englishConcept}</span>
                    </div>
                    <div className="truncate text-[10px] text-slate-300">{item.summary}</div>
                  </div>
                  {isSelected ? (
                    <ChevronDown size={12} className="shrink-0 text-[#2DD4BF] mt-0.5" />
                  ) : (
                    <ChevronRight size={12} className="shrink-0 text-slate-500 mt-0.5" />
                  )}
                </button>

                {isSelected && (
                  <div className="border-t border-[#1F242D]/80 p-2 space-y-2 text-[10px] bg-[#070A0F]">
                    <div className="rounded bg-[#12161E] p-1.5 font-mono text-[9px] text-amber-300">
                      {item.grammar}
                    </div>

                    <p className="text-slate-300 leading-relaxed">{item.description}</p>

                    <div className="relative rounded border border-[#1F242D] bg-[#090E17] p-2 font-mono text-[9px]">
                      <div className="absolute right-1.5 top-1.5 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(item.codeSnippet, item.id)}
                          title="Copy snippet"
                          className="rounded bg-[#161A21] p-1 text-slate-300 hover:text-white"
                        >
                          {copiedId === item.id ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
                        </button>
                        {onInsertCode && (
                          <button
                            type="button"
                            onClick={() => onInsertCode(item.codeSnippet)}
                            title="Insert into editor"
                            className="rounded bg-[#2DD4BF]/20 px-1.5 py-0.5 text-[8px] font-bold text-[#2DD4BF] hover:bg-[#2DD4BF]/30"
                          >
                            Tii godo
                          </button>
                        )}
                      </div>
                      <pre className="text-sky-200 overflow-x-auto whitespace-pre-wrap">{item.codeSnippet}</pre>
                    </div>

                    <div className="space-y-0.5">
                      <div className="text-[9px] font-bold text-slate-400 uppercase">Chike mag Tiyo:</div>
                      {item.rules.map((rule, idx) => (
                        <div key={idx} className="flex items-start gap-1 text-slate-300 text-[9px]">
                          <span className="text-[#2DD4BF]">•</span>
                          <span>{rule}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Full Expanded Puonjruok Viewer
  return (
    <div
      data-testid="puonjruok-full-viewer"
      className="flex h-full flex-col overflow-hidden bg-[#090E17] text-slate-200"
    >
      {/* Top Banner & Header */}
      <div className="border-b border-[#1E293B] bg-gradient-to-r from-[#090E17] via-[#0E1526] to-[#131C31] px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#38BDF8] to-[#F43F5E] p-2 text-white shadow-lg shadow-sky-950/50">
              <BookOpen size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">Puonjruok mar Abuya</h1>
                <span className="rounded-full bg-[#38BDF8]/20 px-2 py-0.5 text-[10px] font-semibold text-[#38BDF8] border border-[#38BDF8]/40">
                  Dholuo Syntax &amp; Reference
                </span>
                <span className="rounded-full bg-[#F43F5E]/20 px-2 py-0.5 text-[10px] font-semibold text-[#F43F5E] border border-[#F43F5E]/40">
                  Lolwe-Dusk Theme Aligned
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Chenro mag Dholuo — Pure African Language Programming Reference, Syntax Grammar, Types &amp; Capabilities
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenFile && (
              <button
                type="button"
                onClick={() => onOpenFile("examples/abuya_independent.aby")}
                className="flex items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#0F172A] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#1E293B] hover:text-white"
              >
                <FileCode2 size={13} className="text-[#38BDF8]" />
                <span>Open Core Example (.aby)</span>
              </button>
            )}
          </div>
        </div>

        {/* Search & Category Filter Navigation */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[280px] flex-1 max-w-md">
            <Search size={13} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Manyo weche (e.g. tich, dok, miyo, !{ler}, Namba64)..."
              className="w-full rounded-lg border border-[#1E293B] bg-[#090E17]/80 py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-[#38BDF8] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
            {(
              [
                { id: "all", label: "Duto (All)", count: PUONJRUOK_DOCUMENTATION_ITEMS.length },
                {
                  id: "syntax",
                  label: "Chike (Syntax)",
                  count: PUONJRUOK_DOCUMENTATION_ITEMS.filter((i) => i.category === "syntax").length,
                },
                {
                  id: "types",
                  label: "Kido (Types)",
                  count: PUONJRUOK_DOCUMENTATION_ITEMS.filter((i) => i.category === "types").length,
                },
                {
                  id: "effects",
                  label: "Thuolo (Effects)",
                  count: PUONJRUOK_DOCUMENTATION_ITEMS.filter((i) => i.category === "effects").length,
                },
                {
                  id: "stdlib",
                  label: "Piny (@c/@yath)",
                  count: PUONJRUOK_DOCUMENTATION_ITEMS.filter((i) => i.category === "stdlib").length,
                },
                {
                  id: "lexicon",
                  label: "Weche (Lexicon)",
                  count: PUONJRUOK_DOCUMENTATION_ITEMS.filter((i) => i.category === "lexicon").length,
                },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                  activeCategory === cat.id
                    ? "bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/50 font-semibold"
                    : "border border-transparent bg-[#0F172A] text-slate-400 hover:text-slate-200"
                }`}
              >
                <span>{cat.label}</span>
                <span className="text-[10px] opacity-70">({cat.count})</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Topic Selector */}
        <div className="w-80 shrink-0 border-r border-[#1E293B] bg-[#0A0D14] overflow-y-auto p-2.5 space-y-1.5">
          <div className="px-2 py-1 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
            Weche mag Chenro ({filteredItems.length})
          </div>

          {filteredItems.map((item) => {
            const isSelected = item.id === activeDoc.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  if (onSelectKeyword) onSelectKeyword(item.dholuoKeyword);
                }}
                className={`flex w-full items-start justify-between rounded-lg p-2.5 text-left transition ${
                  isSelected
                    ? "border border-[#38BDF8]/50 bg-[#131C31] text-white shadow-sm"
                    : "border border-transparent bg-[#0D111A] text-slate-300 hover:border-[#1E293B] hover:bg-[#121824]"
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-mono text-xs font-bold ${
                        item.themeColorClass ?? (isSelected ? "text-[#38BDF8]" : "text-slate-200")
                      }`}
                    >
                      {item.dholuoKeyword}
                    </span>
                    <span className="text-[10px] text-slate-400 truncate">· {item.englishConcept}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">{item.summary}</p>
                </div>
                <span className="shrink-0 rounded bg-[#090E17] px-1.5 py-0.5 font-mono text-[9px] text-slate-400 uppercase">
                  {item.category}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right Detail Pane */}
        <div className="min-h-0 flex-1 overflow-y-auto p-6 bg-[#090E17]">
          <div className="max-w-4xl space-y-5">
            {/* Header of Active Document */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E293B] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold tracking-tight text-white font-mono">
                    {activeDoc.dholuoKeyword}
                  </h2>
                  <span className="rounded bg-[#1E293B] px-2 py-0.5 text-xs font-semibold text-[#38BDF8]">
                    {activeDoc.englishConcept}
                  </span>
                  {activeDoc.pronunciation && (
                    <span className="rounded bg-[#0F172A] px-2 py-0.5 font-mono text-xs text-amber-300 border border-amber-500/20">
                      {activeDoc.pronunciation}
                    </span>
                  )}
                  <span className="rounded bg-purple-950/40 border border-purple-500/30 px-2 py-0.5 text-xs text-purple-300 font-mono">
                    Category: {activeDoc.category}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-300 leading-relaxed">{activeDoc.summary}</p>
              </div>

              {/* Theme highlight pill */}
              <div className="flex items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#0E1526] px-3 py-1.5 text-xs">
                <Palette size={13} className="text-[#F43F5E]" />
                <span className="text-slate-400">Lolwe-Dusk Token:</span>
                <span className={`font-mono font-bold ${activeDoc.themeColorClass ?? "text-[#38BDF8]"}`}>
                  {activeDoc.dholuoKeyword.split(" ")[0]}
                </span>
              </div>
            </div>

            {/* Formal Syntax Grammar Box */}
            <div className="rounded-xl border border-[#1E293B] bg-[#0D121F] p-4 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#38BDF8] uppercase tracking-wider">
                <Terminal size={13} />
                <span>Formal Grammar &amp; Usage</span>
              </div>
              <div className="rounded-lg bg-[#070A11] p-3 font-mono text-xs text-amber-300 overflow-x-auto whitespace-pre-wrap border border-[#1E293B]/70">
                {activeDoc.grammar}
              </div>
            </div>

            {/* Description & Linguistic Context */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Puonj &amp; Chenro (Linguistic &amp; Architectural Context)
              </h3>
              <p className="text-sm leading-relaxed text-slate-300">{activeDoc.description}</p>
            </div>

            {/* Code Snippet Box with Copy & Insert */}
            <div className="rounded-xl border border-[#1E293B] bg-[#0B101D] overflow-hidden shadow-lg">
              <div className="flex items-center justify-between border-b border-[#1E293B] bg-[#0E1526] px-4 py-2 text-xs">
                <div className="flex items-center gap-2 font-mono text-slate-300">
                  <Code2 size={13} className="text-[#38BDF8]" />
                  <span>Ranyisi mar Chenro (Pure Dholuo Snippet)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(activeDoc.codeSnippet, activeDoc.id)}
                    className="flex items-center gap-1 rounded bg-[#1A233A] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#253252] transition"
                  >
                    {copiedId === activeDoc.id ? (
                      <>
                        <Check size={12} className="text-emerald-400" />
                        <span className="text-emerald-400">Osekopi!</span>
                      </>
                    ) : (
                      <>
                        <Copy size={12} />
                        <span>Kopi (Copy)</span>
                      </>
                    )}
                  </button>

                  {onInsertCode && (
                    <button
                      type="button"
                      onClick={() => onInsertCode(activeDoc.codeSnippet)}
                      className="flex items-center gap-1 rounded bg-[#38BDF8] px-2.5 py-1 text-xs font-bold text-[#090E17] hover:bg-sky-300 transition"
                    >
                      <Zap size={12} />
                      <span>Tii godo e Editor (Insert)</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="p-4 font-mono text-xs text-sky-200 overflow-x-auto bg-[#070A11] leading-relaxed">
                <pre>{activeDoc.codeSnippet}</pre>
              </div>
            </div>

            {/* Chike mag Chenro (Rules & Invariants) */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Chike mag Tiyo (Compiler Rules &amp; Invariants)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {activeDoc.rules.map((rule, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 rounded-lg border border-[#1E293B] bg-[#0C111C] p-3 text-xs text-slate-300"
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#38BDF8]/20 font-mono text-[10px] font-bold text-[#38BDF8]">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{rule}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Related Keywords */}
            {activeDoc.relatedKeywords.length > 0 && (
              <div className="border-t border-[#1E293B] pt-4 flex items-center gap-2 flex-wrap text-xs">
                <span className="text-slate-400">Weche moko moluwo (Related Keywords):</span>
                {activeDoc.relatedKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => {
                      const match = PUONJRUOK_DOCUMENTATION_ITEMS.find(
                        (i) => i.dholuoKeyword.includes(kw) || i.id === kw,
                      );
                      if (match) setSelectedId(match.id);
                      else setSearch(kw);
                    }}
                    className="rounded bg-[#131C31] px-2 py-0.5 font-mono text-xs text-[#38BDF8] border border-[#38BDF8]/30 hover:bg-[#1E293B]"
                  >
                    {kw}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
