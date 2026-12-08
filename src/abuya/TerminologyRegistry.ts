import fs from "node:fs";
import path from "node:path";

export type ValidationStatus =
  | "pending"
  | "provisional"
  | "verified"
  | "rejected"
  | "formal_convention";

export type ConstructCategory =
  | "declaration"
  | "conditional_match"
  | "control"
  | "coroutine"
  | "result_constructor"
  | "boolean_literal"
  | "ownership_marker"
  | "effect_marker"
  | "operator"
  | "type";

export interface TerminologyRecord {
  id: string;
  surface: string;
  canonicalConcept: string;
  proposedMeaning: string;
  category: ConstructCategory;
  validationStatus: ValidationStatus;
  linguisticOrigin: string;
  allomorphs: string[];
  atrNotes?: string;
  toneNotes?: string;
  reviewNotes: string[];
  example: string;
  introducedIn: string;
}

export interface ValidationSummary {
  total: number;
  byStatus: Record<ValidationStatus, number>;
  pendingTerms: string[];
  verifiedTerms: string[];
}

const DEFAULT_RECORDS: TerminologyRecord[] = [
  {
    id: "kw.chwech",
    surface: "chwech",
    canonicalConcept: "binding_declaration",
    proposedMeaning: "Binding / declaration",
    category: "declaration",
    validationStatus: "pending",
    linguisticOrigin: "Dholuo lexical proposal (unverified for binding semantics)",
    allomorphs: ["chwech", "chwêch", "chwɛch"],
    atrNotes: "Optional +ATR/-ATR allomorphs resolve to identical canonical Chwech token.",
    toneNotes: "Tone diacritics ignored by parser; stored as pronunciation metadata only.",
    reviewNotes: ["Requires native Dholuo speaker review for lexical binding suitability."],
    example: "chwech ^count: I64 = 42;",
    introducedIn: "0.1.0",
  },
  {
    id: "kw.nyiso",
    surface: "nyiso",
    canonicalConcept: "conditional_pattern_selection",
    proposedMeaning: "Conditional / pattern selection",
    category: "conditional_match",
    validationStatus: "pending",
    linguisticOrigin: "Dholuo lexical proposal ('to show / indicate')",
    allomorphs: ["nyiso", "nyîso", "nyïso"],
    atrNotes: "ATR variants map to canonical Nyiso.",
    reviewNotes: ["Evaluated for both branch conditionals and exhaustive ADT matching."],
    example: "nyiso result { Yie(v) => v, Ketho(e) => 0 }",
    introducedIn: "0.1.0",
  },
  {
    id: "kw.dwoko",
    surface: "dwoko",
    canonicalConcept: "return",
    proposedMeaning: "Return from function",
    category: "control",
    validationStatus: "pending",
    linguisticOrigin: "Dholuo lexical proposal ('to return / give back')",
    allomorphs: ["dwoko", "dwôko", "dwɔkɔ"],
    atrNotes: "ATR variants map to canonical Dwoko.",
    reviewNotes: ["Pending confirmation for control-flow return vs iteration usage."],
    example: "dwoko ^value;",
    introducedIn: "0.1.0",
  },
  {
    id: "kw.miyo",
    surface: "miyo",
    canonicalConcept: "coroutine_actor",
    proposedMeaning: "Coroutine / actor operation",
    category: "coroutine",
    validationStatus: "pending",
    linguisticOrigin: "Dholuo lexical proposal ('to give / grant')",
    allomorphs: ["miyo", "mîyo", "mïyo"],
    reviewNotes: ["Used for lazy Stream<T> coroutines and structured actor generators."],
    example: "miyo ticks() -> Stream<I64> !{pure} { yield 1; }",
    introducedIn: "0.1.0",
  },
  {
    id: "ctor.yie",
    surface: "Yie",
    canonicalConcept: "result_ok",
    proposedMeaning: "Successful Result<T, E> variant",
    category: "result_constructor",
    validationStatus: "pending",
    linguisticOrigin: "Dholuo lexical proposal ('agree / accept')",
    allomorphs: ["Yie"],
    reviewNotes: ["Paired with Ketho(E) as algebraic Result<T, E> constructor."],
    example: "Yie(42)",
    introducedIn: "0.1.0",
  },
  {
    id: "ctor.ketho",
    surface: "Ketho",
    canonicalConcept: "result_err",
    proposedMeaning: "Error / failure Result<T, E> variant",
    category: "result_constructor",
    validationStatus: "pending",
    linguisticOrigin: "Dholuo lexical proposal ('spoil / fault / error')",
    allomorphs: ["Ketho"],
    reviewNotes: ["Paired with Yie(T) for explicit algebraic error propagation."],
    example: 'Ketho("invalid input")',
    introducedIn: "0.1.0",
  },
  {
    id: "lit.adiera",
    surface: "adiera",
    canonicalConcept: "bool_true",
    proposedMeaning: "Boolean true (provisional)",
    category: "boolean_literal",
    validationStatus: "provisional",
    linguisticOrigin: "Dholuo lexical proposal ('truth')",
    allomorphs: ["adiera", "adier"],
    reviewNotes: ["Provisional pending canonical boolean pair standardization."],
    example: "chwech ok: Bool = adiera;",
    introducedIn: "0.1.0",
  },
  {
    id: "lit.ma_adiera",
    surface: "ma adiera",
    canonicalConcept: "bool_truth_compound",
    proposedMeaning: "Compound boolean truth literal (provisional)",
    category: "boolean_literal",
    validationStatus: "provisional",
    linguisticOrigin: "Dholuo lexical proposal ('that which is true')",
    allomorphs: ["ma adiera"],
    reviewNotes: ["Provisional two-word boolean literal under linguistic review."],
    example: "nyiso flag == ma adiera { dwoko 1; }",
    introducedIn: "0.1.0",
  },
  {
    id: "lit.miriambo",
    surface: "miriambo",
    canonicalConcept: "bool_false",
    proposedMeaning: "Boolean false (provisional)",
    category: "boolean_literal",
    validationStatus: "provisional",
    linguisticOrigin: "Dholuo lexical proposal ('falsehood')",
    allomorphs: ["miriambo"],
    reviewNotes: ["Provisional false boolean literal."],
    example: "chwech fail: Bool = miriambo;",
    introducedIn: "0.1.0",
  },
  {
    id: "morph.owned",
    surface: "^",
    canonicalConcept: "ownership_move",
    proposedMeaning: "Owned value / ownership transfer",
    category: "ownership_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler morphological marker (not a Dholuo affix claim)",
    allomorphs: ["^"],
    reviewNotes: ["Transfers ownership; invalidates previous owner unless Copy."],
    example: "chwech ^x: String = ^input;",
    introducedIn: "0.1.0",
  },
  {
    id: "morph.shared_borrow",
    surface: "&",
    canonicalConcept: "shared_borrow",
    proposedMeaning: "Shared immutable borrow",
    category: "ownership_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler morphological marker",
    allomorphs: ["&"],
    reviewNotes: ["Multiple concurrent shared borrows allowed; mutation forbidden."],
    example: "function len(&items: List<I64>) -> I64 !{pure}",
    introducedIn: "0.1.0",
  },
  {
    id: "morph.excl_borrow",
    surface: "&!",
    canonicalConcept: "exclusive_borrow",
    proposedMeaning: "Exclusive mutable borrow",
    category: "ownership_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler morphological marker",
    allomorphs: ["&!"],
    reviewNotes: ["Exclusive mutable access; forbids concurrent & or &! borrows."],
    example: "function push(&!items: List<I64>, v: I64) -> Unit !{mut}",
    introducedIn: "0.1.0",
  },
  {
    id: "morph.effect",
    surface: "!{...}",
    canonicalConcept: "effect_annotation",
    proposedMeaning: "Explicit effect set declaration (pure, mut, io, net, sys, clock, unsafe)",
    category: "effect_marker",
    validationStatus: "formal_convention",
    linguisticOrigin: "Explicit ABUYA compiler effect-system annotation",
    allomorphs: ["!{pure}", "!{mut}", "!{io}", "!{net}", "!{sys}", "!{clock}", "!{unsafe}"],
    reviewNotes: ["Verified statically across call graph and runtime capability boundaries."],
    example: "function read_cfg(&path: String) -> Result<String, String> !{io} { ... }",
    introducedIn: "0.1.0",
  },
];

export class TerminologyRegistry {
  private records = new Map<string, TerminologyRecord>();
  private surfaceIndex = new Map<string, string>();

  constructor(initialRecords: TerminologyRecord[] = DEFAULT_RECORDS) {
    for (const rec of initialRecords) {
      this.register(rec);
    }
  }

  static fromVocabularyFile(vocabPath?: string): TerminologyRegistry {
    const registry = new TerminologyRegistry(DEFAULT_RECORDS);
    const resolved = vocabPath ?? path.resolve(process.cwd(), "terminology", "vocabulary.json");
    if (!fs.existsSync(resolved)) return registry;
    try {
      const raw = JSON.parse(fs.readFileSync(resolved, "utf-8")) as {
        phase1_spec_registry?: {
          constructs?: Array<{
            construct: string;
            proposed_meaning: string;
            category?: string;
            validation_status?: string;
            linguistic_origin?: string;
            example?: string;
          }>;
        };
      };
      for (const c of raw.phase1_spec_registry?.constructs ?? []) {
        const existing = registry.lookupBySurface(c.construct);
        if (existing) {
          const st = normalizeStatus(c.validation_status);
          if (st) existing.validationStatus = st;
        }
      }
    } catch {
      // Keep built-in defaults if file cannot be read
    }
    return registry;
  }

  register(record: TerminologyRecord): void {
    const copy: TerminologyRecord = {
      ...record,
      allomorphs: [...record.allomorphs],
      reviewNotes: [...record.reviewNotes],
    };
    this.records.set(copy.id, copy);
    this.surfaceIndex.set(copy.surface.normalize("NFC"), copy.id);
    for (const allo of copy.allomorphs) {
      this.surfaceIndex.set(allo.normalize("NFC"), copy.id);
    }
  }

  get(id: string): TerminologyRecord | undefined {
    return this.records.get(id);
  }

  lookupBySurface(surface: string): TerminologyRecord | undefined {
    const id = this.surfaceIndex.get(surface.normalize("NFC"));
    return id ? this.records.get(id) : undefined;
  }

  all(): TerminologyRecord[] {
    return Array.from(this.records.values());
  }

  byStatus(status: ValidationStatus): TerminologyRecord[] {
    return this.all().filter((r) => r.validationStatus === status);
  }

  byCategory(category: ConstructCategory): TerminologyRecord[] {
    return this.all().filter((r) => r.category === category);
  }

  setValidationStatus(surfaceOrId: string, status: ValidationStatus, reviewerNote?: string): boolean {
    const rec = this.records.get(surfaceOrId) ?? this.lookupBySurface(surfaceOrId);
    if (!rec) return false;
    rec.validationStatus = status;
    if (reviewerNote && reviewerNote.trim()) {
      rec.reviewNotes.push(reviewerNote.trim());
    }
    return true;
  }

  summary(): ValidationSummary {
    const byStatus: Record<ValidationStatus, number> = {
      pending: 0,
      provisional: 0,
      verified: 0,
      rejected: 0,
      formal_convention: 0,
    };
    const pendingTerms: string[] = [];
    const verifiedTerms: string[] = [];
    for (const r of this.records.values()) {
      byStatus[r.validationStatus] += 1;
      if (r.validationStatus === "pending" || r.validationStatus === "provisional") {
        pendingTerms.push(r.surface);
      } else if (r.validationStatus === "verified") {
        verifiedTerms.push(r.surface);
      }
    }
    return {
      total: this.records.size,
      byStatus,
      pendingTerms,
      verifiedTerms,
    };
  }

  toJSON(): { specVersion: string; summary: ValidationSummary; records: TerminologyRecord[] } {
    return {
      specVersion: "0.1.0",
      summary: this.summary(),
      records: this.all(),
    };
  }

  toMarkdownReport(): string {
    const lines = [
      "# ABUYA Terminology Validation Registry",
      "",
      "| Surface | Concept | Category | Status | Origin |",
      "| --- | --- | --- | --- | --- |",
    ];
    for (const r of this.all()) {
      lines.push(
        `| \`${r.surface}\` | ${r.proposedMeaning} | ${r.category} | ${r.validationStatus} | ${r.linguisticOrigin} |`,
      );
    }
    return lines.join("\n");
  }
}

function normalizeStatus(raw?: string): ValidationStatus | null {
  if (!raw) return null;
  if (
    raw === "pending" ||
    raw === "provisional" ||
    raw === "verified" ||
    raw === "rejected" ||
    raw === "formal_convention"
  ) {
    return raw;
  }
  return null;
}

export const defaultTerminologyRegistry = TerminologyRegistry.fromVocabularyFile();
