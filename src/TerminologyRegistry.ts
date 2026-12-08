export enum TokenStatus {
  Pending = "Pending",
  Approved = "Approved",
  Rejected = "Rejected",
}

export interface LanguageToken {
  name: string;
  dholuoEquivalent: string;
  status: TokenStatus;
  documentation: string;
}

export const INITIAL_LANGUAGE_TOKENS: LanguageToken[] = [
  {
    name: "chwech",
    dholuoEquivalent: "chwech",
    status: TokenStatus.Pending,
    documentation:
      "Proposed binding and declaration construct (`chwech ^name: Type = value;`). Linguistic validation in Dholuo is pending speaker review.",
  },
  {
    name: "nyiso",
    dholuoEquivalent: "nyiso (to show / indicate)",
    status: TokenStatus.Pending,
    documentation:
      "Proposed conditional branch and exhaustive pattern-matching construct (`nyiso expr { ... }`). Linguistic validation is pending.",
  },
  {
    name: "dwoko",
    dholuoEquivalent: "dwoko (to return / give back)",
    status: TokenStatus.Pending,
    documentation:
      "Proposed function return construct (`dwoko value;`). Linguistic validation for control-flow return semantics is pending.",
  },
  {
    name: "miyo",
    dholuoEquivalent: "miyo (to give / grant)",
    status: TokenStatus.Pending,
    documentation:
      "Proposed coroutine and lightweight actor operation construct (`miyo gen() -> Stream<T> { yield v; }`). Linguistic validation is pending.",
  },
  {
    name: "Yie",
    dholuoEquivalent: "yie (agree / accept)",
    status: TokenStatus.Pending,
    documentation:
      "Proposed successful Result<T, E> constructor variant (`Yie(value)`). Linguistic validation is pending.",
  },
  {
    name: "Ketho",
    dholuoEquivalent: "ketho (spoil / fault / error)",
    status: TokenStatus.Pending,
    documentation:
      "Proposed failure Result<T, E> constructor variant (`Ketho(error)`). Linguistic validation is pending.",
  },
];

export class TerminologyRegistry {
  private readonly tokens = new Map<string, LanguageToken>();

  constructor(initialTokens: LanguageToken[] = INITIAL_LANGUAGE_TOKENS) {
    for (const token of initialTokens) {
      this.register({ ...token });
    }
  }

  register(token: LanguageToken): void {
    this.tokens.set(token.name.normalize("NFC"), { ...token });
  }

  get(name: string): LanguageToken | undefined {
    return this.tokens.get(name.normalize("NFC"));
  }

  setStatus(name: string, status: TokenStatus): boolean {
    const token = this.get(name);
    if (!token) return false;
    token.status = status;
    return true;
  }

  list(): LanguageToken[] {
    return Array.from(this.tokens.values());
  }

  byStatus(status: TokenStatus): LanguageToken[] {
    return this.list().filter((token) => token.status === status);
  }
}

export const terminologyRegistry = new TerminologyRegistry();
