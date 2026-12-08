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
    status: TokenStatus.Approved,
    documentation:
      "Approved binding and declaration construct (`chwech ^name: Type = value;`). Official native Dholuo terminology in Abuya.",
  },
  {
    name: "nyiso",
    dholuoEquivalent: "nyiso (to show / indicate)",
    status: TokenStatus.Approved,
    documentation:
      "Approved conditional branch and exhaustive pattern-matching construct (`nyiso expr { ... }`). Official native Dholuo terminology in Abuya.",
  },
  {
    name: "dwoko",
    dholuoEquivalent: "dwoko (to return / give back)",
    status: TokenStatus.Approved,
    documentation:
      "Approved function return construct (`dwoko value;`). Official native Dholuo terminology in Abuya.",
  },
  {
    name: "miyo",
    dholuoEquivalent: "miyo (to give / grant)",
    status: TokenStatus.Approved,
    documentation:
      "Approved coroutine and lightweight actor operation construct (`miyo gen() -> Aora<Namba64> !{ler} { chiw_achiel 1; }`). Official native Dholuo terminology in Abuya.",
  },
  {
    name: "Yie",
    dholuoEquivalent: "yie (agree / accept)",
    status: TokenStatus.Approved,
    documentation:
      "Approved successful Duoko<T, E> constructor variant (`Yie(value)`). Official native Dholuo terminology in Abuya.",
  },
  {
    name: "Ketho",
    dholuoEquivalent: "ketho (spoil / fault / error)",
    status: TokenStatus.Approved,
    documentation:
      "Approved failure Duoko<T, E> constructor variant (`Ketho(error)`). Official native Dholuo terminology in Abuya.",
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
